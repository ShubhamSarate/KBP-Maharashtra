// Parses pasted questions. Blocks are separated by a blank line:
//
//   1. महाराष्ट्राची राजधानी कोणती?
//   A) मुंबई
//   B) पुणे
//   C) नागपूर
//   D) नाशिक
//   Ans: A
//   Exp: optional explanation
//
// Options may be written A) A. (A) a) 1) etc. Answer line: "Ans:", "Answer:" or "उत्तर:" with A-D or 1-4.

const OPT_RE = /^\(?([A-Da-d1-4])[\).:\]]\s*(.+)$/;
const ANS_RE = /^(?:ans(?:wer)?|उत्तर)\s*[:\-–=]?\s*\(?([A-Da-d1-4])\)?\s*$/i;
const EXP_RE = /^(?:exp(?:lanation)?|स्पष्टीकरण)\s*[:\-–]\s*(.*)$/i;
const NUM_PREFIX_RE = /^(?:q(?:uestion)?\s*)?\d+\s*[\).:\-]\s*|^q\s*[:.]\s*/i;

function letter(ch) {
  const c = String(ch).toUpperCase();
  return { '1': 'A', '2': 'B', '3': 'C', '4': 'D' }[c] || c;
}

function parseQuestions(text) {
  const blocks = String(text || '').replace(/\r\n?/g, '\n').split(/\n\s*\n/).map(b => b.trim()).filter(Boolean);
  const questions = [];
  const errors = [];

  blocks.forEach((block, i) => {
    const lines = block.split('\n').map(l => l.trim()).filter(Boolean);
    const qLines = [];
    const opts = {};
    let answer = null, explanation = null, lastOpt = null;

    for (const line of lines) {
      let m;
      if ((m = line.match(ANS_RE))) { answer = letter(m[1]); lastOpt = null; continue; }
      if ((m = line.match(EXP_RE))) { explanation = m[1]; lastOpt = null; continue; }
      if ((m = line.match(OPT_RE)) && (Object.keys(opts).length > 0 || qLines.length > 0)) {
        const l = letter(m[1]);
        if (!opts[l]) { opts[l] = m[2].trim(); lastOpt = l; continue; }
      }
      if (lastOpt) opts[lastOpt] += ' ' + line;          // option wrapped onto next line
      else if (explanation !== null) explanation += ' ' + line;
      else qLines.push(line);
    }

    const label = `Question block ${i + 1}`;
    const qText = qLines.join('\n').replace(NUM_PREFIX_RE, '').trim();
    if (!qText) { errors.push(`${label}: question text missing`); return; }
    const missing = ['A', 'B', 'C', 'D'].filter(l => !opts[l]);
    if (missing.length) { errors.push(`${label} ("${qText.slice(0, 40)}"): option ${missing.join(', ')} missing`); return; }
    if (!answer) { errors.push(`${label} ("${qText.slice(0, 40)}"): answer line missing (e.g. "Ans: B")`); return; }

    questions.push({ text: qText, a: opts.A, b: opts.B, c: opts.C, d: opts.D, correct: answer, explanation: explanation || null });
  });

  return { questions, errors };
}

module.exports = { parseQuestions };
