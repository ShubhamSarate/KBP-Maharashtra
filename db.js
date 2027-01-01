// Database layer: uses Node's built-in SQLite (node:sqlite), no native packages needed.
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

// Load settings from app/.env if it exists (SMTP password etc. — never commit that file).
const ENV_FILE = path.join(__dirname, '.env');
if (fs.existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'kbp.db'));

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  mobile TEXT,
  pass_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'student',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS batches (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  fee INTEGER NOT NULL DEFAULT 200,
  is_open INTEGER NOT NULL DEFAULT 1,
  prize_note TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS enrollments (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending',   -- pending | approved | rejected
  utr TEXT,
  screenshot TEXT,                          -- file in private/ (admin only)
  admin_note TEXT,
  created_at INTEGER NOT NULL,
  reviewed_at INTEGER,
  UNIQUE (user_id, batch_id)
);

CREATE TABLE IF NOT EXISTS papers (
  id INTEGER PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  starts_at INTEGER NOT NULL,
  duration_min INTEGER NOT NULL DEFAULT 90,
  late_min INTEGER NOT NULL DEFAULT 10,
  ends_at INTEGER NOT NULL,
  marks_per_q REAL NOT NULL DEFAULT 1,
  negative REAL NOT NULL DEFAULT 0,
  instructions TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY,
  paper_id INTEGER NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  text TEXT NOT NULL,
  opt_a TEXT NOT NULL,
  opt_b TEXT NOT NULL,
  opt_c TEXT NOT NULL,
  opt_d TEXT NOT NULL,
  correct TEXT NOT NULL CHECK (correct IN ('A','B','C','D')),
  explanation TEXT
);

CREATE TABLE IF NOT EXISTS attempts (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  paper_id INTEGER NOT NULL REFERENCES papers(id) ON DELETE CASCADE,
  started_at INTEGER NOT NULL,
  deadline INTEGER NOT NULL,
  submitted_at INTEGER,
  answers TEXT NOT NULL DEFAULT '{}',
  score REAL,
  correct INTEGER,
  wrong INTEGER,
  unattempted INTEGER,
  tab_switches INTEGER NOT NULL DEFAULT 0,
  UNIQUE (user_id, paper_id)
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS winners (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  title TEXT,          -- e.g. "जानेवारी 2027 · ऑनलाइन टॉपर"
  score TEXT,          -- e.g. "346 / 400"
  prize TEXT,
  photo TEXT,          -- file in uploads/
  position INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

-- Outgoing email queue. dedupe_key stops the same email (e.g. one result per student per paper) being sent twice.
CREATE TABLE IF NOT EXISTS email_outbox (
  id INTEGER PRIMARY KEY,
  dedupe_key TEXT UNIQUE,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  html TEXT NOT NULL,
  text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',   -- pending | sent | failed | preview
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  next_try_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  sent_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_outbox_pending ON email_outbox(status, next_try_at);

CREATE TABLE IF NOT EXISTS password_resets (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_questions_paper ON questions(paper_id, position);
CREATE INDEX IF NOT EXISTS idx_attempts_paper ON attempts(paper_id);
CREATE INDEX IF NOT EXISTS idx_papers_batch ON papers(batch_id, starts_at);
`);

const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');   // public images: winner photos, custom QR
const PRIVATE_DIR = path.join(DATA_DIR, 'private');  // payment screenshots: admin only
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(PRIVATE_DIR, { recursive: true });

// Small prepared-statement cache
const cache = new Map();
function stmt(sql) {
  let s = cache.get(sql);
  if (!s) { s = db.prepare(sql); cache.set(sql, s); }
  return s;
}
const q = {
  get: (sql, ...p) => stmt(sql).get(...p),
  all: (sql, ...p) => stmt(sql).all(...p),
  run: (sql, ...p) => stmt(sql).run(...p),
};

function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

// ---------- passwords ----------
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}
function verifyPassword(pw, stored) {
  const [alg, saltHex, hashHex] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const hash = crypto.scryptSync(pw, Buffer.from(saltHex, 'hex'), 64);
  const expected = Buffer.from(hashHex, 'hex');
  return expected.length === hash.length && crypto.timingSafeEqual(hash, expected);
}

// Same checks on a background thread, so hundreds of students logging in together do not block the site.
const scrypt = (pw, salt, n) => new Promise((ok, fail) => crypto.scrypt(pw, salt, n, (e, k) => (e ? fail(e) : ok(k))));
async function hashPasswordAsync(pw) {
  const salt = crypto.randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${(await scrypt(pw, salt, 64)).toString('hex')}`;
}
async function verifyPasswordAsync(pw, stored) {
  const [alg, saltHex, hashHex] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(hashHex, 'hex'), hash = await scrypt(pw, Buffer.from(saltHex, 'hex'), 64);
  return expected.length === hash.length && crypto.timingSafeEqual(hash, expected);
}

// ---------- settings ----------
// Everything the admin can edit on the public pages. Keys are listed in ADMIN_CONTENT_FIELDS (views.js).
const DEFAULT_SETTINGS = {
  announcement: '',
  hero_badge: 'ऑनलाइन बॅच प्रवेश सुरू',
  hero_title: 'ऑफलाइन परीक्षेच्या वेळीच, आता घरबसल्या ऑनलाइन परीक्षा',
  hero_text: 'महाराष्ट्र पोलीस भरतीची तयारी करणाऱ्या विद्यार्थ्यांसाठी KBP चा रविवारचा पेपर आता ऑनलाइनही. तोच पेपर, त्याच वेळी — महाराष्ट्रात कुठूनही.',
  prize_title: 'मासिक ऑनलाइन टॉपर बक्षीस',
  prize_amount: '',
  prize_text: 'महिन्यातील 4 रविवारच्या पेपरचे एकूण गुण सर्वाधिक असणाऱ्या एका ऑनलाइन विद्यार्थ्याला बक्षीस दिले जाईल.',
  offline_note: 'ऑफलाइन परीक्षेचा प्राइझ पूल फक्त ऑफलाइन परीक्षेसाठी आहे. ऑनलाइन बॅचसाठी स्वतंत्र मासिक बक्षीस आहे.',
  instagram_url: 'https://www.instagram.com/kbp_maharashtra/',
  whatsapp_number: '',
  contact_email: '',
  upi_id: '',
  payee_name: 'KBP Maharashtra',
  qr_image: '',
  faq: `Q: नोंदणी किंवा लॉगिनसाठी पैसे लागतात का?
A: नाही. खाते तयार करणे आणि लॉगिन मोफत आहे. फी फक्त मासिक बॅचमध्ये प्रवेश घेताना भरायची असते.

Q: परीक्षा कधी असते?
A: दर रविवारी, ऑफलाइन परीक्षेच्या वेळीच. वेळापत्रक "माझ्या परीक्षा" पानावर दिसते.

Q: पेमेंट केल्यानंतर बॅच कधी सुरू होते?
A: तुम्ही UTR नंबर व स्क्रीनशॉट पाठवल्यानंतर KBP टीम पेमेंट तपासून बॅच सुरू करते. सहसा काही तासांत.

Q: निकाल कधी मिळतो?
A: पेपरची वेळ संपल्यानंतर लगेच गुण, उत्तरतालिका आणि रँक दिसतात.

Q: एखादा पेपर चुकला तर?
A: चुकलेल्या पेपरचे गुण 0 धरले जातात. इतर पेपर तुम्ही देऊ शकता.

Q: मोबाईलवर परीक्षा देता येईल का?
A: हो. Android किंवा iPhone वर कोणत्याही ब्राउझरमधून परीक्षा देता येते.`,
  terms_text: '',
  refund_text: '',
  privacy_text: '',
};
function getSettings() {
  const out = { ...DEFAULT_SETTINGS };
  for (const r of q.all('SELECT key, value FROM settings')) out[r.key] = r.value;
  return out;
}
function setSetting(key, value) {
  q.run('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);
}

// ---------- time helpers (India Standard Time) ----------
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
// "2027-01-03T11:00" (typed in IST) -> epoch ms
function parseIST(local) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(String(local || ''))) return NaN;
  return Date.parse(local + ':00+05:30');
}
// epoch ms -> "2027-01-03T11:00" for <input type="datetime-local">
function toISTInput(ms) {
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 16);
}
function fmtIST(ms, withDate = true) {
  const opts = withDate
    ? { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }
    : { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' };
  return new Date(ms).toLocaleString('en-IN', opts);
}

// ---------- scoring ----------
function parseAnswers(json) {
  try { const o = JSON.parse(json || '{}'); return o && typeof o === 'object' ? o : {}; }
  catch { return {}; }
}

function scoreAttempt(attempt, paper) {
  const questions = q.all('SELECT id, correct FROM questions WHERE paper_id = ?', paper.id);
  const answers = parseAnswers(attempt.answers);
  let correct = 0, wrong = 0, unattempted = 0;
  for (const qu of questions) {
    const a = answers[qu.id];
    if (!a) unattempted++;
    else if (a === qu.correct) correct++;
    else wrong++;
  }
  const score = Math.round((correct * paper.marks_per_q - wrong * paper.negative) * 100) / 100;
  return { score, correct, wrong, unattempted };
}

function finalizeAttempt(attemptId, now = Date.now()) {
  const attempt = q.get('SELECT * FROM attempts WHERE id = ?', attemptId);
  if (!attempt || attempt.submitted_at) return attempt;
  const paper = q.get('SELECT * FROM papers WHERE id = ?', attempt.paper_id);
  const r = scoreAttempt(attempt, paper);
  q.run('UPDATE attempts SET submitted_at = ?, score = ?, correct = ?, wrong = ?, unattempted = ? WHERE id = ? AND submitted_at IS NULL',
    Math.min(now, attempt.deadline), r.score, r.correct, r.wrong, r.unattempted, attemptId);
  return q.get('SELECT * FROM attempts WHERE id = ?', attemptId);
}

// Auto-submit any attempt whose time ran out (student closed the browser, etc.)
function finalizeExpired(now = Date.now()) {
  const rows = q.all('SELECT id FROM attempts WHERE submitted_at IS NULL AND deadline < ?', now - 30_000);
  for (const r of rows) finalizeAttempt(r.id, now);
}

// Re-score every submitted attempt of a paper (after admin fixes an answer key)
function rescorePaper(paperId) {
  const paper = q.get('SELECT * FROM papers WHERE id = ?', paperId);
  for (const a of q.all('SELECT * FROM attempts WHERE paper_id = ? AND submitted_at IS NOT NULL', paperId)) {
    const r = scoreAttempt(a, paper);
    q.run('UPDATE attempts SET score = ?, correct = ?, wrong = ?, unattempted = ? WHERE id = ?', r.score, r.correct, r.wrong, r.unattempted, a.id);
  }
}

// ---------- leaderboards ----------
// Monthly leaderboard: sum of scores over the batch's papers whose exam window has ended.
function batchLeaderboard(batchId, now = Date.now()) {
  const papers = q.all('SELECT * FROM papers WHERE batch_id = ? ORDER BY starts_at', batchId);
  const ended = papers.filter(p => p.ends_at <= now);
  const endedIds = new Set(ended.map(p => p.id));
  const attempts = q.all(`
    SELECT a.user_id, a.paper_id, a.score, a.submitted_at - a.started_at AS taken, u.name
    FROM attempts a JOIN papers p ON p.id = a.paper_id JOIN users u ON u.id = a.user_id
    WHERE p.batch_id = ? AND a.submitted_at IS NOT NULL AND u.role != 'admin'`, batchId); // an admin trying a paper is not ranked
  const byUser = new Map();
  for (const a of attempts) {
    if (!endedIds.has(a.paper_id)) continue;
    let row = byUser.get(a.user_id);
    if (!row) { row = { user_id: a.user_id, name: a.name, scores: {}, total: 0, time: 0, count: 0 }; byUser.set(a.user_id, row); }
    row.scores[a.paper_id] = a.score;
    row.total = Math.round((row.total + a.score) * 100) / 100;
    row.time += a.taken;
    row.count++;
  }
  const rows = [...byUser.values()].sort((x, y) => y.total - x.total || x.time - y.time);
  rankRows(rows, r => [r.total, r.time]);
  return { papers, ended, rows };
}

function paperLeaderboard(paperId) {
  const rows = q.all(`
    SELECT a.user_id, a.score, a.correct, a.wrong, a.submitted_at - a.started_at AS time, u.name
    FROM attempts a JOIN users u ON u.id = a.user_id
    WHERE a.paper_id = ? AND a.submitted_at IS NOT NULL AND u.role != 'admin'
    ORDER BY a.score DESC, time ASC`, paperId);
  rankRows(rows, r => [r.score, r.time]);
  return rows;
}

// Standard competition ranking (1, 2, 2, 4): ties on score AND time share a rank.
function rankRows(rows, key) {
  let prev = null;
  rows.forEach((r, i) => {
    const k = key(r).join('|');
    r.rank = (prev && prev.k === k) ? prev.rank : i + 1;
    prev = { k, rank: r.rank };
  });
}

module.exports = {
  db, q, tx, DATA_DIR, UPLOAD_DIR, PRIVATE_DIR, DEFAULT_SETTINGS, hashPassword, verifyPassword, hashPasswordAsync, verifyPasswordAsync, getSettings, setSetting,
  parseIST, toISTInput, fmtIST, parseAnswers, finalizeAttempt, finalizeExpired,
  rescorePaper, batchLeaderboard, paperLeaderboard,
};
