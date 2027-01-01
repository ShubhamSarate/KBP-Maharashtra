// Reads a Word question paper (.docx) and turns it into MCQs for the admin to review.
//
//   docxToLines(buffer) -> { lines, fonts }   the document's text, one entry per line, with Word's
//                                             automatic numbering ("1.", "A)") written out as text
//   parsePaper(lines)   -> { questions, ignored, warnings }
//
// Nothing here guesses an answer: if the answer is not written in the file, `correct` is '' and the
// question gets an entry in `issues`, so the admin has to choose it on the review page.
const zlib = require('zlib');

const MAX_ENTRY = 40 * 1024 * 1024; // refuse absurdly large (or malicious) XML inside the file
const PICTURE = '\uE001';
const EQUATION = '\uE002';

class WordError extends Error {}

// ---------------------------------------------------------------- zip + xml

function unzip(buf, wanted) {
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new WordError('This file is damaged or is not a Word (.docx) file.');
  const out = {};
  let p = buf.readUInt32LE(end + 16);
  for (let n = buf.readUInt16LE(end + 10); n > 0; n--) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new WordError('This Word file is damaged.');
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28), extra = buf.readUInt16LE(p + 30), comment = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    if (wanted.includes(name)) {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + size);
      out[name] = (method === 0 ? data : zlib.inflateRawSync(data, { maxOutputLength: MAX_ENTRY })).toString('utf8');
    }
    p += 46 + nameLen + extra + comment;
  }
  return out;
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unesc = s => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
  if (e[0] !== '#') return ENT[e] ?? m;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n <= 0x10ffff ? String.fromCodePoint(n) : '';
});

// Calls open(name, attrs), close(name) and text(str) for each piece of the XML.
function walk(xml, { open, close, text }) {
  const re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = re.exec(xml))) {
    if (m[5] !== undefined) { text?.(unesc(m[5])); continue; }
    if (!m[2]) continue;
    if (m[1]) { close?.(m[2]); continue; }
    const attrs = {};
    for (const a of m[3].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = unesc(a[2] ?? a[3]);
    open?.(m[2], attrs);
    if (m[4]) close?.(m[2]);
  }
}

// ---------------------------------------------------------------- Word's automatic numbering

function readNumbering(xml) {
  const abstract = {}, nums = {};
  let abs = null, num = null, lvl = null, over = null;
  walk(xml || '', {
    open(n, a) {
      const v = a['w:val'];
      if (n === 'w:abstractNum') abs = abstract[a['w:abstractNumId']] = {};
      else if (n === 'w:num') num = nums[a['w:numId']] = { abs: null, start: {}, levels: {} };
      else if (n === 'w:abstractNumId' && num) num.abs = v;
      else if (n === 'w:lvlOverride') over = a['w:ilvl'];
      else if (n === 'w:startOverride' && num) num.start[over] = Number(v);
      else if (n === 'w:lvl') { lvl = { start: 1, fmt: 'decimal', text: '' }; (num ? num.levels : abs)[a['w:ilvl']] = lvl; }
      else if (lvl && n === 'w:start') lvl.start = Number(v);
      else if (lvl && n === 'w:numFmt') lvl.fmt = v;
      else if (lvl && n === 'w:lvlText') lvl.text = v || '';
    },
    close(n) {
      if (n === 'w:abstractNum') abs = null;
      else if (n === 'w:num') num = null;
      else if (n === 'w:lvl') lvl = null;
    },
  });
  return { abstract, nums };
}

// Styles can carry numbering too (e.g. "List Number").
function readStyleNumbering(xml) {
  const styles = {};
  let s = null;
  walk(xml || '', {
    open(n, a) {
      if (n === 'w:style') s = styles[a['w:styleId']] = {};
      else if (s && n === 'w:basedOn') s.base = a['w:val'];
      else if (s && n === 'w:numId') s.numId = a['w:val'];
      else if (s && n === 'w:ilvl') s.ilvl = a['w:val'];
    },
    close(n) { if (n === 'w:style') s = null; },
  });
  return id => {
    for (let i = 0; id && styles[id] && i < 10; i++, id = styles[id].base) if (styles[id].numId) return styles[id];
    return null;
  };
}

const ROMAN = [[10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
function roman(n) { let s = ''; for (const [v, r] of ROMAN) while (n >= v) { s += r; n -= v; } return s; }
function fmtNum(n, fmt) {
  switch (fmt) {
    case 'lowerLetter': return String.fromCharCode(97 + (n - 1) % 26);
    case 'upperLetter': return String.fromCharCode(65 + (n - 1) % 26);
    case 'lowerRoman': return roman(n);
    case 'upperRoman': return roman(n).toUpperCase();
    case 'hindiVowels': return 'अआइई'[n - 1] || String(n);
    case 'hindiConsonants': return 'कखगघ'[n - 1] || String(n);
    case 'none': case 'bullet': return '';
    default: return String(n);
  }
}

function numberer({ abstract, nums }) {
  const counters = {}, restarted = new Set();
  return (numId, ilvl) => {
    const num = nums[numId];
    if (!num) return '';
    const levels = { ...abstract[num.abs], ...num.levels };
    const lv = levels[ilvl];
    if (!lv) return '';
    const c = counters[num.abs] ??= {};
    for (const [l, start] of Object.entries(num.start)) {
      const key = numId + ':' + l;
      if (!restarted.has(key)) { restarted.add(key); c[l] = start - 1; }
    }
    c[ilvl] = (c[ilvl] ?? lv.start - 1) + 1;
    for (const l of Object.keys(c)) if (Number(l) > Number(ilvl)) delete c[l];
    if (lv.fmt === 'bullet' || lv.fmt === 'none') return '';
    return lv.text.replace(/%(\d)/g, (m, d) => {
      const L = levels[d - 1];
      return L ? fmtNum(c[d - 1] ?? L.start, L.fmt) : '';
    });
  };
}

// ---------------------------------------------------------------- document text

const SUP = Object.fromEntries([...'0123456789+-=()n'].map((c, i) => [c, [...'⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿ'][i]]));
const SUB = Object.fromEntries([...'0123456789+-=()'].map((c, i) => [c, [...'₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎'][i]]));
function raise(t, kind) { // 10² must not become 102
  const map = kind === 'superscript' ? SUP : SUB;
  if ([...t].every(c => map[c] || c === ' ')) return [...t].map(c => map[c] || c).join('');
  return t.trim() ? (kind === 'superscript' ? '^' : '_') + (t.trim().length > 1 ? `(${t.trim()})` : t.trim()) : t;
}

// Old Marathi typing fonts store Latin letters that only LOOK like Marathi in that font.
const LEGACY_FONT = /^(kruti|devlys|shree[-_ ]?(dev|lipi)|shree\d|shivaji|dvb|dv[-_ ]?(ot|tt|bw)|aps[-_ ]|akruti|chanakya|walkman|millennium|yogesh|sulekha|ism[-_ ])/i;

function docxToLines(buf) {
  if (buf.length > 4 && buf.readUInt32BE(0) === 0xd0cf11e0) {
    throw new WordError('This is an old Word file (.doc) or is password-protected. Open it in Word, choose File → Save As → "Word Document (.docx)" without a password, and upload that.');
  }
  let parts;
  try { parts = unzip(buf, ['word/document.xml', 'word/numbering.xml', 'word/styles.xml']); } catch (e) {
    throw e instanceof WordError ? e : new WordError('This Word file could not be read. Open it in Word, save it again as .docx, and try again.');
  }
  if (!parts['word/document.xml']) throw new WordError('This is not a Word (.docx) file.');
  const label = numberer(readNumbering(parts['word/numbering.xml']));
  const styleNum = readStyleNumbering(parts['word/styles.xml']);

  const lines = [], fonts = new Set();
  const paras = []; // stack: text boxes put a paragraph inside a paragraph
  const tables = []; // stack: tables can be nested
  let run = null, inText = false, skip = 0, inPPr = false;
  const cur = () => paras[paras.length - 1];
  const add = s => { if (cur()) cur().text += s; };
  const emit = text => {
    const cell = tables[tables.length - 1]?.cell;
    (cell || lines).push(...text.replace(/[\u200b\ufeff\u00ad]/g, '').replace(/\u00a0/g, ' ').split('\n').map(l => l.replace(/[ ]{2,}/g, '  ').trim()));
  };

  walk(parts['word/document.xml'], {
    open(n, a) {
      if (skip) { if (n === 'mc:Fallback') skip++; return; }
      switch (n) {
        case 'mc:Fallback': skip = 1; break; // duplicate copy of a text box / drawing
        case 'w:p': paras.push({ text: '', numId: null, ilvl: null, style: null }); break;
        case 'w:pPr': inPPr = true; break;
        case 'w:pStyle': if (cur()) cur().style = a['w:val']; break;
        case 'w:numId': if (inPPr && cur()) cur().numId = a['w:val']; break;
        case 'w:ilvl': if (inPPr && cur()) cur().ilvl = a['w:val']; break;
        case 'w:r': run = { font: null, vert: null, hidden: false }; break;
        case 'w:rFonts': if (run) run.font = a['w:ascii'] || a['w:hAnsi'] || null; break;
        case 'w:vertAlign': if (run) run.vert = a['w:val']; break;
        case 'w:vanish': if (run && !/^(0|false)$/.test(a['w:val'] || '')) run.hidden = true; break;
        case 'w:t': case 'm:t': inText = true; break;
        case 'w:tab': if (!inPPr) add('\t'); break;
        case 'w:br': case 'w:cr': add('\n'); break;
        case 'w:noBreakHyphen': add('-'); break;
        case 'w:sym': add('�'); break;
        case 'w:drawing': case 'w:pict': case 'w:object': add(PICTURE); break;
        case 'm:oMath': add(EQUATION); break;
        case 'w:tbl': tables.push({ rows: [], row: null, cell: null }); break;
        case 'w:tr': if (tables.length) tables[tables.length - 1].row = []; break;
        case 'w:tc': if (tables.length) tables[tables.length - 1].cell = []; break;
      }
    },
    close(n) {
      if (skip) { if (n === 'mc:Fallback') skip--; return; }
      const t = tables[tables.length - 1];
      switch (n) {
        case 'w:pPr': inPPr = false; break;
        case 'w:r': run = null; break;
        case 'w:t': case 'm:t': inText = false; break;
        case 'w:p': {
          const p = paras.pop();
          if (!p) break;
          const fromStyle = p.numId ? null : styleNum(p.style);
          const numId = p.numId || fromStyle?.numId;
          const prefix = numId && numId !== '0' && p.text.trim() ? label(numId, p.ilvl || fromStyle?.ilvl || '0') : '';
          emit(prefix ? prefix + ' ' + p.text : p.text);
          break;
        }
        case 'w:tc': if (t) { t.row?.push(t.cell.filter(Boolean)); t.cell = null; } break;
        case 'w:tr': if (t?.row) { t.rows.push(t.row); t.row = null; } break;
        case 'w:tbl': {
          tables.pop();
          const out = tableLines(t.rows);
          (tables[tables.length - 1]?.cell || lines).push(...out);
          break;
        }
      }
    },
    text(s) {
      if (skip || !inText || run?.hidden) return;
      if (run?.font && s.trim() && LEGACY_FONT.test(run.font)) fonts.add(run.font);
      add(run?.vert === 'superscript' || run?.vert === 'subscript' ? raise(s, run.vert) : s);
    },
  });
  return { lines, fonts: [...fonts] };
}

// A table can be: one question per row, an answer key, or just layout around normal text.
function tableLines(rows) {
  const out = [''];
  const flat = rows.map(r => r.map(c => c.join(' ').trim()));
  for (let i = 0; i < flat.length; i++) {
    const cells = flat[i];
    // No | Question | A | B | C | D | Answer | (Explanation)
    if (cells.length >= 6 && cells.some(x => /^(question|प्रश्न)/i.test(x)) && cells.some(x => /^(ans|correct|उत्तर|बरोबर|योग्य)/i.test(x)) && cells.every(x => x.length < 25)) continue; // heading row
    const numbered = NUM_ONLY.test(cells[0] || '');
    const c = numbered || (!cells[0] && cells.length > 6) ? cells.slice(1) : cells;
    if (c.length >= 5 && (c[0] || '').length > 3 && c.slice(1, 5).every(Boolean) && !ANY_LETTER.test(c[1])) {
      const ans = c[5] || '';
      out.push(`${numbered ? cells[0].replace(/\D+$/, '') + '. ' : ''}${c[0]}`,
        ...['A', 'B', 'C', 'D'].map((l, k) => `${l}) ${c[k + 1].replace(/^\(?[A-Da-d]\s*[).]\s*/, '')}`),
        ...(ans ? [`Ans: ${ans}`] : []), ...(c[6] ? [`Exp: ${c[6]}`] : []), '');
      continue;
    }
    // Answer key with numbers in one row and answers in the row below.
    const next = flat[i + 1];
    const label = cells[0] && !NUM_ONLY.test(cells[0]) ? 1 : 0;
    const a = cells.slice(label).filter(Boolean), b = (next || []).slice(label).filter(Boolean);
    if (a.length > 1 && a.length === b.length && a.every((x, k) => NUM_ONLY.test(x) && (k === 0 || toNum(x) === toNum(a[k - 1]) + 1)) && b.every(x => toLetter(x))) {
      out.push(a.map((x, k) => `${toNum(x)}-${toLetter(b[k])}`).join('  '));
      i++;
      continue;
    }
    // Answer key in columns: 1 | A | 2 | B …
    const f = cells.filter(Boolean);
    if (f.length >= 2 && f.length % 2 === 0 && f.every((x, k) => (k % 2 ? toLetter(x) : NUM_ONLY.test(x)))) {
      out.push(f.map((x, k) => (k % 2 ? toLetter(x) + '  ' : toNum(x) + '-')).join(''));
      continue;
    }
    for (const cell of rows[i]) out.push(...cell);
  }
  out.push('');
  return out;
}

// ---------------------------------------------------------------- recognising the parts of a question

const L4 = ['A', 'B', 'C', 'D'];
const STYLES = { // ways of writing the four option labels
  upper: ['A', 'B', 'C', 'D'],
  lower: ['a', 'b', 'c', 'd'],
  mr: ['अ', 'ब', 'क', 'ड'],
  mrVowel: ['अ', 'आ', 'इ', 'ई'],
  digit: ['[1१]', '[2२]', '[3३]', '[4४]'],
};
const DIGITS = '0-9०-९';
const toNum = s => Number(String(s).replace(/[०-९]/g, d => '०१२३४५६७८९'.indexOf(d)).replace(/\D/g, ''));
const NUM_ONLY = new RegExp(`^[${DIGITS}]{1,3}[.)]?$`);
const ANY_LETTER = new RegExp(`^[A-D]$`, 'i');
const LETTER_OF = { अ: 'A', ब: 'B', क: 'C', ड: 'D', आ: 'B', इ: 'C', ई: 'D', 1: 'A', 2: 'B', 3: 'C', 4: 'D', '१': 'A', '२': 'B', '३': 'C', '४': 'D' };
function toLetter(s) {
  const m = String(s).trim().match(/^[([]?\s*([A-Da-dअबकडआइई1-4१-४])\s*[)\].]?$/);
  return m ? LETTER_OF[m[1]] || m[1].toUpperCase() : null;
}

const ANS_WORD = '(?:correct\\s+ans(?:wer)?|ans(?:wer)?|(?:बरोबर|योग्य|अचूक)\\s+(?:उत्तर|पर्याय)|उत्तर)';
const ANS_RE = new RegExp(`^[(\\[]?\\s*${ANS_WORD}\\s*(?:[.:\\-–—=]+\\s*|\\s+(?=[(\\[]?\\s*[A-Da-dअबकड1-4१-४]\\s*[)\\]]*\\.?$))(.+?)$`, 'i');
const ANS_TAIL_RE = new RegExp(`^(.*\\S)[\\s]+([(\\[]?\\s*${ANS_WORD}\\s*[.:\\-–—=]+\\s*(?:(?:पर्याय|option)\\s*)?[(\\[]?\\s*[A-Da-dअबकड1-4१-४]\\s*[)\\]]*\\.?)$`, 'i');
const EXP_RE = /^(?:exp(?:lanation)?|sol(?:ution)?|स्पष्टीकरण)\s*[.:\-–—]+\s*(.*)$/i;
const KEY_RE = /^(?:answer\s*key|answers|उत्तर\s*-?\s*(?:तालिका|सूची|पत्रिका)|उत्तरे)\s*[:.\-–]*$/i;
const KEY_PAIR = new RegExp(`(?:^|[\\s,;|])(?:q\\.?\\s*)?([${DIGITS}]{1,3})\\s*(?:[).:\\-–—=\\]]+\\s*|\\s+)[(\\[]?([A-Da-dअबकड1-4१-४])[)\\]]?(?=$|[\\s,;|.])`, 'gi');
const Q_RE = new RegExp(`^(?:(?:question|que|q|प्रश्न|प्र)\\s*[.:]?\\s*(?:क्र(?:मांक)?\\s*[.:]?\\s*)?)?[(\\[]?([${DIGITS}]{1,3})\\s*[).:\\-–\\]]+(?![${DIGITS}])\\s*(.*)$`, 'i');
const Q_WORD_RE = new RegExp(`^(?:question|que|q|प्रश्न|प्र)\\s*[.:]?\\s*(?:क्र(?:मांक)?\\s*[.:]?\\s*)?([${DIGITS}]{1,3})\\s+(.*)$`, 'i');

const marker = ch => `[(\\[]?\\s?${ch}\\s?[).\\]:।]`;
const ONE = Object.entries(STYLES).map(([style, chs]) => [style, chs.map(ch => new RegExp(`^${marker(ch)}(?![${DIGITS}])\\s*(.*)$`))]);

// "A) मुंबई  B) पुणे  C) नागपूर  D) नाशिक" on one line -> separate lines (also after the question text).
function splitOptions(line) {
  for (const chs of Object.values(STYLES)) {
    const at = chs.map(ch => [...line.matchAll(new RegExp(`(^|\\s|[?:।])(${marker(ch)})(?![${DIGITS}])`, 'g'))].map(m => m.index + m[1].length));
    // All four in order; take the last possible A so "1. text 1) a 2) b 3) c 4) d" works.
    for (const a of [...at[0]].reverse()) {
      const b = at[1].find(x => x > a), c = at[2].find(x => x > b), d = at[3].find(x => x > c);
      if (d !== undefined) return [line.slice(0, a), line.slice(a, b), line.slice(b, c), line.slice(c, d), line.slice(d)].map(s => s.trim()).filter(Boolean);
    }
    // Two or three that start the line: "A) x   B) y".
    const first = at.findIndex(x => x[0] === 0);
    if (first >= 0) {
      const cuts = [0];
      for (let k = first + 1; k < 4; k++) { const x = at[k].find(v => v > cuts[cuts.length - 1]); if (x === undefined) break; cuts.push(x); }
      if (cuts.length > 1) return cuts.map((c, i) => line.slice(c, cuts[i + 1]).trim());
    }
  }
  return [line];
}

function optionOf(line) { // all readings of a line as an option: [{style, i, text}]
  const out = [];
  for (const [style, res] of ONE) res.forEach((re, i) => { const m = line.match(re); if (m) out.push({ style, i, text: m[1].trim(), line }); });
  return out;
}

function prepare(raw) {
  const out = [];
  for (const line of raw) {
    if (!line.trim()) { out.push(''); continue; }
    const t = line.match(ANS_TAIL_RE);
    for (const part of splitOptions(t ? t[1] : line)) out.push(part);
    if (t) out.push(t[2].trim());
  }
  return out;
}

// ---------------------------------------------------------------- the paper

function parsePaper(rawLines) {
  const lines = prepare(rawLines);
  const qs = [], ignored = [], warnings = [], key = new Map();
  let cur = null, pending = [], expl = false, inKey = false, keyDup = false;

  const drop = () => { ignored.push(...pending.filter(Boolean)); pending = []; };
  const start = (num, text) => { drop(); cur = { num, text: text ? [text] : [], opts: [], style: null, raw: [], ans: null, exp: null }; qs.push(cur); expl = false; };
  const full = () => cur && cur.opts.length === 4;
  // The labels seen so far were statements inside the question, not its options.
  const demote = () => { cur.text.push(...cur.raw); cur.opts = []; cur.raw = []; cur.style = null; };
  const addOpt = o => { cur.style = o.style; cur.opts.push(o.text); cur.raw.push(o.line); expl = false; };
  // After a full set of options, is "1) …" a second set (1) 2) 3) 4)) or the next question?
  const digitsFollow = i => {
    const seen = [];
    for (let k = i + 1; k < lines.length && seen.length < 3; k++) {
      const o = optionOf(lines[k]);
      if (!o.length) { if (ANS_RE.test(lines[k])) break; continue; }
      const d = o.find(x => x.style === 'digit');
      if (!d) break;
      seen.push(d.i);
    }
    return seen.join() === '1,2,3';
  };

  const digitNext = i => {
    for (let k = i + 1; k < lines.length; k++) {
      const o = optionOf(lines[k]);
      if (o.length) return o.some(x => x.style === 'digit' && x.i === 1);
      if (ANS_RE.test(lines[k]) || Q_RE.test(lines[k])) return false;
    }
    return false;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) { if (!cur || full()) pending.push(''); continue; }
    if (KEY_RE.test(line)) { drop(); inKey = true; cur = null; continue; }
    if (inKey) {
      const pairs = [...line.matchAll(KEY_PAIR)];
      // Real questions can follow an answer key (next section).
      if (!pairs.length && Q_RE.test(line) && line.length > 12) inKey = false;
      else {
        for (const m of pairs) {
          const n = toNum(m[1]);
          if (key.has(n)) keyDup = true;
          key.set(n, toLetter(m[2]));
        }
        if (!pairs.length) ignored.push(line);
        continue;
      }
    }

    let m;
    if (cur && cur.opts.length && (m = line.match(ANS_RE))) { cur.ans = m[1].trim(); expl = false; continue; }
    if (cur && cur.opts.length && (m = line.match(EXP_RE))) { cur.exp = m[1].trim(); expl = true; continue; }

    const q = line.match(Q_RE) || line.match(Q_WORD_RE);
    const qn = q ? toNum(q[1]) : null;
    const worded = q && /^[a-zप]/i.test(line);
    const os = worded ? [] : optionOf(line);

    if (os.length && cur && cur.ans === null) {
      const next = os.find(o => o.i === cur.opts.length && (!cur.style || o.style === cur.style));
      // "1." right after a question is its first option only if "2" comes next; otherwise it is a new question.
      if (next && !full() && (next.style !== 'digit' || next.i > 0 || digitNext(i))) { addOpt(next); continue; }
      const first = os.find(o => o.i === 0 && o.style !== cur.style);
      if (first && cur.opts.length && (first.style !== 'digit' || digitsFollow(i))) { demote(); addOpt(first); continue; }
      // अ) then आ): the style was guessed from the first label only.
      const alt = cur.opts.length === 1 && os.find(o => o.i === 1 && o.style === 'mrVowel' && cur.style === 'mr');
      if (alt) { addOpt(alt); continue; }
    }
    if (q) { start(qn, q[2].trim()); continue; }
    if (os.length && os.some(o => o.i === 0) && (!cur || full() || cur.ans !== null)) {
      // Options of a question that has no number: its text is the last block before them.
      const at = pending.lastIndexOf('', pending.length - 2);
      const text = pending.slice(at + 1).filter(Boolean);
      if (text.length) {
        pending = pending.slice(0, at + 1);
        start(null, text.join('\n'));
        addOpt(os.find(o => o.i === 0));
        continue;
      }
    }
    // "2.25 × 4 = ?" directly after question 1
    const tight = (full() || cur?.ans) && cur.num && line.match(new RegExp(`^([${DIGITS}]{1,3})[.)](.+)$`));
    if (tight && toNum(tight[1]) === cur.num + 1) { start(cur.num + 1, tight[2].trim()); continue; }

    if (!cur || cur.ans !== null || full()) {
      if (expl && cur) { cur.exp += (cur.exp ? '\n' : '') + line; continue; }
      pending.push(line);
    } else if (cur.opts.length) cur.opts[cur.opts.length - 1] += ' ' + line;
    else cur.text.push(line);
  }
  drop();

  // Instructions such as "1. सर्व प्रश्न सोडवा." look like questions but have no options and no answer.
  const firstReal = qs.findIndex(x => x.opts.length);
  const real = firstReal < 0 ? [] : qs.slice(firstReal);
  for (const x of firstReal < 0 ? qs : qs.slice(0, firstReal)) ignored.push(`${x.num ?? ''}. ${x.text.join(' ')}`);

  const numsOf = real.map(x => x.num).filter(n => n !== null);
  const unique = new Set(numsOf).size === numsOf.length;
  const useKey = key.size > 0 && unique && !keyDup;
  if (key.size && !useKey) warnings.push('The answer key was not used because question numbers repeat in this file. Choose the answers below, or number the questions 1, 2, 3… without restarting.');
  if (useKey) {
    const have = new Set(real.map((x, i) => x.num ?? i + 1));
    const extra = [...key.keys()].filter(n => !have.has(n));
    if (extra.length) warnings.push(`The answer key has answers for question ${extra.join(', ')}, but those questions were not found.`);
  }
  for (let i = 1; i < real.length; i++) {
    const a = real[i - 1].num, b = real[i].num;
    if (a && b && b > a + 1) warnings.push(`Question ${b === a + 2 ? a + 1 : `${a + 1} to ${b - 1}`} was not found in the file (numbering jumps from ${a} to ${b}).`);
  }

  const questions = real.map((x, i) => finish(x, useKey ? key.get(x.num ?? i + 1) : undefined));
  return { questions, ignored: ignored.filter(s => s.replace(/[\s_\-*=.]/g, '')), warnings };
}

const norm = s => s.toLowerCase().replace(/[\s.,;:'"()]/g, '');

function finish(x, fromKey) {
  const issues = [];
  const all = [x.text.join('\n'), ...x.opts, x.exp || ''].join('');
  if (all.includes(PICTURE)) issues.push('This question has a picture in the Word file. Pictures are not imported.');
  if (all.includes(EQUATION)) issues.push('This question has a Word equation. Check that it reads correctly.');
  if (all.includes('�')) issues.push('A symbol could not be read and shows as �.');
  const clean = s => s.replace(/[\uE001\uE002]/g, '').replace(/[ \t]{2,}|\t/g, ' ').trim();
  const text = clean(x.text.join('\n')), o = x.opts.map(clean);
  while (o.length < 4) o.push('');

  let correct = '';
  if (x.ans !== null) {
    const raw = clean(x.ans).replace(/^(?:पर्याय|option)\s*(?:क्र(?:मांक)?\.?)?\s*[:.\-]?\s*/i, '').replace(/^[([]\s*(.*?)\s*[)\]]$/, '$1');
    const lone = toLetter(raw);
    const same = o.map((v, i) => (v && norm(v) === norm(raw) ? L4[i] : null)).filter(Boolean);
    const isNum = new RegExp(`^[1-4१-४]$`).test(raw);
    if (lone && isNum && x.style !== 'digit' && same.length && same[0] !== lone) {
      issues.push(`The answer "${raw}" could mean option ${lone} or the value ${raw}. Choose the right one.`);
    } else if (lone) correct = lone;
    else if (same.length === 1) correct = same[0];
    else {
      const m = raw.match(/^[([]?\s*([A-Da-dअबकड1-4१-४])\s*[).\]:\-–]+\s*(.*)$/);
      const l = m && toLetter(m[1]);
      if (l) {
        correct = l;
        const other = o.findIndex(v => v && norm(v) === norm(m[2]));
        if (other >= 0 && L4[other] !== l) { correct = ''; issues.push(`The answer line says "${raw}", but that text is option ${L4[other]}. Choose the right one.`); }
      } else issues.push(`The answer "${raw.slice(0, 60)}" does not match any option.`);
    }
    if (correct && fromKey && fromKey !== correct) { issues.push(`The answer under the question (${correct}) and in the answer key (${fromKey}) are different.`); correct = ''; }
  } else if (fromKey) correct = fromKey;
  else issues.push('No answer found in the file. Choose it.');

  if (!text) issues.push('Question text is missing.');
  const missing = L4.filter((l, i) => !o[i]);
  if (missing.length) issues.push(`Option ${missing.join(', ')} is missing.`);
  const seen = o.filter(Boolean).map(s => s.toLowerCase());
  if (new Set(seen).size < seen.length) issues.push('Two options are the same.');
  return { num: x.num, text, a: o[0], b: o[1], c: o[2], d: o[3], correct, explanation: clean(x.exp || ''), issues };
}

function importDocx(buf) {
  const { lines, fonts } = docxToLines(buf);
  const r = parsePaper(lines);
  if (fonts.length) r.warnings.unshift(`This file uses an old non-Unicode Marathi font (${fonts.join(', ')}). Its text will show as English letters on the website. Convert the file to Unicode (Mangal / Nirmala UI) first, then upload it again.`);
  return r;
}

module.exports = { importDocx, docxToLines, parsePaper, WordError };
