const express = require('express');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const QRCode = require('qrcode');
const {
  q, tx, UPLOAD_DIR, PRIVATE_DIR, hashPassword, verifyPassword, hashPasswordAsync, verifyPasswordAsync, getSettings, setSetting, parseIST, parseAnswers,
  finalizeAttempt, finalizeExpired, rescorePaper, batchLeaderboard, paperLeaderboard,
} = require('./db');
const V = require('./views');
const { parseQuestions } = require('./parser');
const { importDocx, WordError } = require('./wordimport');
const mail = require('./mailer');
const inbox = require('./inbox');
const passwords = require('./public/password');
const minLength = role => (role === 'admin' ? 10 : 8);
const { findDemo, removeDemo, deleteBatch, isDemoUser } = require('./demo');

const PORT = Number(process.env.PORT) || 3000;
const PROD = process.env.NODE_ENV === 'production';
const SESSION_DAYS = 30;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.urlencoded({ extended: false, limit: '4mb', parameterLimit: 5000 })); // the question review form has 7 fields per question
app.use(express.json({ limit: '1mb' }));
app.use('/static', express.static(path.join(__dirname, 'public'), { maxAge: PROD ? '7d' : 0 }));
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: PROD ? '7d' : 0 }));

// ---------- image uploads ----------
const IMAGE_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
function imageUpload(dir) {
  return multer({
    storage: multer.diskStorage({
      destination: dir,
      filename: (req, file, cb) => cb(null, crypto.randomBytes(12).toString('hex') + IMAGE_TYPES[file.mimetype]),
    }),
    limits: { fileSize: 5 * 1024 * 1024, files: 1 },
    fileFilter: (req, file, cb) => cb(null, !!IMAGE_TYPES[file.mimetype]),
  });
}
const publicUpload = imageUpload(UPLOAD_DIR);
const privateUpload = imageUpload(PRIVATE_DIR);
// Wraps a multer middleware so a too-large / bad file becomes a friendly redirect instead of a 500.
const withUpload = (mw, field, back) => (req, res, next) => mw.single(field)(req, res, err => {
  if (err) return go(res, typeof back === 'function' ? back(req) : back, err.code === 'LIMIT_FILE_SIZE' ? 'फाइल 5 MB पेक्षा मोठी आहे / File is larger than 5 MB' : 'Upload failed', 'err');
  next();
});
// The browser only claims a file is a picture; check its first bytes.
function isRealImage(file) {
  const b = Buffer.alloc(12), fd = fs.openSync(file, 'r');
  try { fs.readSync(fd, b, 0, 12, 0); } finally { fs.closeSync(fd); }
  return b.readUInt32BE(0) === 0x89504e47 || (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) || (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP');
}
// Word question papers are read in memory and never stored.
const wordUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1 } });
const removeFile = (dir, name) => { if (name && /^[a-f0-9]{24}\.(jpg|png|webp)$/.test(name)) fs.rm(path.join(dir, name), { force: true }, () => {}); };

// ---------- security headers + same-origin check on every POST ----------
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'" });
  if (req.secure) res.set('Strict-Transport-Security', 'max-age=15552000');
  if (req.method === 'POST') {
    const origin = req.get('origin');
    if (origin) {
      let host;
      try { host = new URL(origin).host; } catch { host = null; }
      if (host !== req.get('host')) return res.status(403).send('Forbidden');
    }
  }
  next();
});

// ---------- sessions ----------
function cookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) { const v = part.slice(i + 1).trim(); try { out[part.slice(0, i).trim()] = decodeURIComponent(v); } catch { /* someone else's odd cookie */ } }
  }
  return out;
}
function setSession(req, res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  q.run('INSERT INTO sessions(token, user_id, expires_at) VALUES(?, ?, ?)', token, userId, Date.now() + SESSION_DAYS * 864e5);
  res.append('Set-Cookie', `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${req.secure ? '; Secure' : ''}`);
}
app.use((req, res, next) => {
  const token = cookies(req).sid;
  if (token) {
    const u = q.get('SELECT u.id, u.name, u.email, u.mobile, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > ?', token, Date.now());
    if (u) { req.user = u; req.sid = token; }
  }
  next();
});

// ---------- render helpers ----------
app.use((req, res, next) => {
  res.page = (title, body, opts = {}) => res.send(V.layout({
    title, body, user: req.user, settings: getSettings(), unread: req.user && !opts.bare ? inbox.unread(req.user.id) : 0,
    flash: { ok: req.query.ok, err: req.query.err }, ...opts,
  }));
  res.fail = (status, msg) => res.status(status).page(msg, V.errorPage(msg));
  next();
});
const go = (res, url, msg, kind = 'ok') => res.redirect(303, msg ? `${url}${url.includes('?') ? '&' : '?'}${kind}=${encodeURIComponent(msg)}` : url);
const safeNext = n => (/^\/(?![/\\])[^\\\x00-\x1f]*$/.test(String(n || '')) ? String(n) : ''); // only pages of this site

function requireUser(req, res, next) {
  if (!req.user && req.path.startsWith('/api/')) return res.status(401).json({ error: 'login' });
  if (!req.user) return res.redirect(303, '/login?next=' + encodeURIComponent(req.originalUrl));
  next();
}
function requireAdmin(req, res, next) {
  if (!req.user) return res.redirect(303, '/login?next=' + encodeURIComponent(req.originalUrl));
  if (req.user.role !== 'admin') return res.fail(403, 'Admins only');
  next();
}
const int = v => (/^\d+$/.test(String(v)) ? Number(v) : NaN);
const currentBatch = () => q.get('SELECT * FROM batches WHERE is_open = 1 ORDER BY id DESC LIMIT 1');
const isEnrolled = (userId, batchId) => !!q.get("SELECT 1 FROM enrollments WHERE user_id = ? AND batch_id = ? AND status = 'approved'", userId, batchId);
const upiLinkFor = (s, batch) => `upi://pay?pa=${encodeURIComponent(s.upi_id)}&pn=${encodeURIComponent(s.payee_name || 'KBP')}&am=${batch.fee}.00&cu=INR&tn=${encodeURIComponent('KBP ' + batch.name)}`;

// Emails the student when an admin approves or rejects their payment.
function notifyEnrollment(e, status, note) {
  if (!e) return;
  const user = q.get('SELECT * FROM users WHERE id = ?', e.user_id);
  const batch = q.get('SELECT * FROM batches WHERE id = ?', e.batch_id);
  if (!user || !batch) return;
  if (status === 'approved') mail.paymentApproved(user, batch, q.all('SELECT * FROM papers WHERE batch_id = ? ORDER BY starts_at', batch.id));
  else mail.paymentRejected(user, batch, note, e.id);
}

// ---------- simple login rate limit ----------
const loginHits = new Map();
function tooManyLogins(key) {
  const now = Date.now();
  const arr = (loginHits.get(key) || []).filter(t => now - t < 15 * 60e3);
  arr.push(now);
  loginHits.set(key, arr);
  return arr.length > 10;
}

// ================================================================== public

app.get('/', (req, res) => {
  finalizeExpired();
  const now = Date.now();
  const batch = currentBatch();
  const papers = batch ? q.all('SELECT * FROM papers WHERE batch_id = ? ORDER BY starts_at', batch.id) : [];
  const board = batch && req.user ? batchLeaderboard(batch.id) : null; // students' names only after login
  const nextPaper = q.get('SELECT * FROM papers WHERE starts_at > ? ORDER BY starts_at LIMIT 1', now);
  const winners = q.all('SELECT * FROM winners ORDER BY position, id DESC LIMIT 12');
  const stats = { students: q.get("SELECT COUNT(*) AS n FROM users WHERE role = 'student'").n };
  res.page('KBP ऑनलाइन परीक्षा', V.home({ batch, papers, board, user: req.user, settings: getSettings(), winners, nextPaper, stats }), { active: 'home' });
});

for (const kind of ['terms', 'refund', 'privacy']) {
  app.get('/' + kind, (req, res) => res.page(kind, V.policyPage({ kind, settings: getSettings() })));
}

app.get('/register', (req, res) => {
  if (req.user) return res.redirect(303, '/dashboard');
  res.page('नोंदणी', V.authForm({ mode: 'register', next: String(req.query.next || '') }));
});
const wrap = fn => (req, res, next) => fn(req, res, next).catch(next);
app.post('/register', wrap(async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 80);
  const email = String(req.body.email || '').trim().toLowerCase().slice(0, 120);
  const mobile = String(req.body.mobile || '').trim();
  const password = String(req.body.password || '');
  const next = String(req.query.next || '');
  const values = { name, email, mobile };
  const err = !name ? 'कृपया तुमचे नाव लिहा'
    : !EMAIL_RE.test(email) ? 'कृपया योग्य ईमेल आयडी लिहा'
    : !/^[6-9]\d{9}$/.test(mobile) ? 'कृपया 10 अंकी मोबाईल नंबर लिहा'
    : passwords.problem(password, { name, email, mobile }) ? passwords.problem(password, { name, email, mobile })
    : password !== String(req.body.password2 || '') ? 'दोन्ही पासवर्ड सारखे नाहीत'
    : q.get('SELECT 1 FROM users WHERE email = ?', email) ? 'हा ईमेल आधीच नोंदणीकृत आहे. कृपया लॉगिन करा.'
    : null;
  if (err) return res.status(400).page('नोंदणी', V.authForm({ mode: 'register', values, error: err, next }));
  const hash = await hashPasswordAsync(password);
  const r = q.run('INSERT OR IGNORE INTO users(name, email, mobile, pass_hash, created_at) VALUES(?, ?, ?, ?, ?)', name, email, mobile, hash, Date.now());
  if (!r.changes) return res.status(400).page('नोंदणी', V.authForm({ mode: 'register', values, next, error: 'हा ईमेल आधीच नोंदणीकृत आहे. कृपया लॉगिन करा.' })); // tapped twice
  setSession(req, res, Number(r.lastInsertRowid));
  mail.welcome({ id: Number(r.lastInsertRowid), name, email });
  go(res, safeNext(next) || '/dashboard', 'स्वागत आहे! तुमचे खाते तयार झाले.');
}));

app.get('/login', (req, res) => {
  if (req.user) return res.redirect(303, '/dashboard');
  res.page('लॉगिन', V.authForm({ mode: 'login', next: String(req.query.next || '') }));
});
app.post('/login', wrap(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const next = String(req.query.next || '');
  if (tooManyLogins(req.ip + '|' + email)) return res.status(429).page('लॉगिन', V.authForm({ mode: 'login', values: { email }, next, error: 'खूप प्रयत्न झाले. 15 मिनिटांनी पुन्हा प्रयत्न करा.' }));
  const u = q.get('SELECT * FROM users WHERE email = ?', email);
  if (!u || !(await verifyPasswordAsync(password, u.pass_hash))) return res.status(401).page('लॉगिन', V.authForm({ mode: 'login', values: { email }, next, error: 'ईमेल किंवा पासवर्ड चुकीचा आहे' }));
  setSession(req, res, u.id);
  res.redirect(303, safeNext(next) || (u.role === 'admin' ? '/admin' : '/dashboard'));
}));

// ---------- forgot password (email link, valid 1 hour, single use) ----------
const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');

app.get('/forgot', (req, res) => res.page('पासवर्ड विसरलात', V.forgotForm({})));
app.post('/forgot', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return res.status(400).page('पासवर्ड विसरलात', V.forgotForm({ email, error: 'कृपया योग्य ईमेल आयडी लिहा' }));
  if (tooManyLogins('forgot|' + req.ip)) return res.status(429).page('पासवर्ड विसरलात', V.forgotForm({ email, error: 'खूप प्रयत्न झाले. 15 मिनिटांनी पुन्हा प्रयत्न करा.' }));
  const u = q.get('SELECT * FROM users WHERE email = ?', email);
  if (u) {
    const token = crypto.randomBytes(32).toString('hex');
    q.run('INSERT INTO password_resets(token_hash, user_id, expires_at) VALUES(?, ?, ?)', sha256(token), u.id, Date.now() + 3600e3);
    mail.passwordReset(u, token);
  }
  // Same answer whether or not the email exists, so nobody can check who is registered.
  res.page('पासवर्ड विसरलात', V.forgotForm({ sent: true, email }));
});

const PASSWORD_CHANGED = { title: 'पासवर्ड बदलला', body: 'तुमच्या खात्याचा पासवर्ड बदलला आहे. तुम्ही हा बदल केला नसेल तर लगेच KBP शी संपर्क करा.' };

function loadReset(token) {
  if (!/^[a-f0-9]{64}$/.test(String(token || ''))) return null;
  return q.get('SELECT * FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?', sha256(token), Date.now());
}
app.get('/reset', (req, res) => {
  const token = String(req.query.token || '');
  const r = loadReset(token);
  res.page('नवीन पासवर्ड', V.resetForm({ token, invalid: !r, user: r && q.get('SELECT name, email, mobile, role FROM users WHERE id = ?', r.user_id) }));
});
app.post('/reset', (req, res) => {
  const token = String(req.body.token || '');
  const r = loadReset(token);
  if (!r) return res.status(400).page('नवीन पासवर्ड', V.resetForm({ token, invalid: true }));
  const pw = String(req.body.password || '');
  const user = q.get('SELECT * FROM users WHERE id = ?', r.user_id);
  const error = passwords.problem(pw, user, minLength(user.role))
    || (pw !== String(req.body.password2 || '') ? 'दोन्ही पासवर्ड सारखे नाहीत' : '')
    || (verifyPassword(pw, user.pass_hash) ? 'हा तुमचा जुना पासवर्ड आहे. कृपया नवीन पासवर्ड निवडा.' : '');
  if (error) return res.status(400).page('नवीन पासवर्ड', V.resetForm({ token, error, user }));
  tx(() => {
    q.run('UPDATE users SET pass_hash = ? WHERE id = ?', hashPassword(pw), r.user_id);
    q.run('UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL', Date.now(), r.user_id);
    q.run('DELETE FROM sessions WHERE user_id = ?', r.user_id); // log out everywhere
  });
  setSession(req, res, r.user_id);
  inbox.notify(r.user_id, PASSWORD_CHANGED);
  go(res, '/dashboard', 'पासवर्ड बदलला. तुम्ही लॉगिन झाला आहात.');
});

app.post('/logout', (req, res) => {
  if (req.sid) q.run('DELETE FROM sessions WHERE token = ?', req.sid);
  res.append('Set-Cookie', 'sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
  res.redirect(303, '/');
});

// Names and marks are shown only to people who are logged in.
app.get('/leaderboard', requireUser, (req, res) => {
  finalizeExpired();
  const wanted = int(req.query.batch);
  // Only months that have results, plus the current batch. Empty batches are not listed.
  const batches = q.all('SELECT id, name FROM batches b WHERE id IN (?, ?) OR EXISTS (SELECT 1 FROM papers WHERE batch_id = b.id AND ends_at < ?) ORDER BY id DESC',
    currentBatch()?.id ?? 0, Number.isNaN(wanted) ? 0 : wanted, Date.now());
  const batch = q.get('SELECT * FROM batches WHERE id = ?', Number.isNaN(wanted) ? (currentBatch()?.id ?? batches[0]?.id ?? 0) : wanted);
  const board = batch ? batchLeaderboard(batch.id) : null;
  res.page('लीडरबोर्ड', V.leaderboard({ batches, batch, board, user: req.user }), { active: 'board' });
});

app.get('/leaderboard/paper/:id', requireUser, (req, res) => {
  finalizeExpired();
  const paper = q.get('SELECT * FROM papers WHERE id = ?', int(req.params.id));
  if (!paper) return res.fail(404, 'पेपर सापडला नाही');
  if (Date.now() < paper.ends_at) return res.fail(403, 'पेपर संपल्यानंतर लीडरबोर्ड उघडेल');
  res.page(paper.title, V.paperBoard({ paper, rows: paperLeaderboard(paper.id), user: req.user }), { active: 'board' });
});

// ================================================================== student

app.get('/inbox', requireUser, (req, res) => {
  const messages = inbox.open(req.user.id);
  res.page('संदेश', V.inboxPage({ messages }), { active: 'inbox' });
});

app.get('/dashboard', requireUser, (req, res) => {
  finalizeExpired();
  const now = Date.now();
  const batch = currentBatch();
  const enrollment = batch ? q.get('SELECT * FROM enrollments WHERE user_id = ? AND batch_id = ?', req.user.id, batch.id) : null;
  const papers = batch ? q.all('SELECT p.*, (SELECT COUNT(*) FROM questions WHERE paper_id = p.id) AS qcount FROM papers p WHERE batch_id = ? ORDER BY starts_at', batch.id) : [];
  const attempts = {};
  for (const a of q.all('SELECT a.* FROM attempts a JOIN papers p ON p.id = a.paper_id WHERE a.user_id = ? AND p.batch_id = ?', req.user.id, batch?.id ?? 0)) attempts[a.paper_id] = a;
  const history = q.all("SELECT b.id, b.name FROM enrollments e JOIN batches b ON b.id = e.batch_id WHERE e.user_id = ? AND e.status = 'approved' AND b.id != ? ORDER BY b.id DESC", req.user.id, batch?.id ?? 0)
    .map(b => { const r = batchLeaderboard(b.id).rows.find(x => x.user_id === req.user.id); return { ...b, total: r?.total ?? 0, rank: r?.rank }; });
  res.page('माझ्या परीक्षा', V.dashboard({ user: req.user, batch, enrollment, papers, attempts, history, now }), { active: 'dash' });
});

app.get('/pay', requireUser, (req, res) => {
  const batch = currentBatch();
  if (!batch) return go(res, '/dashboard');
  const enrollment = q.get('SELECT * FROM enrollments WHERE user_id = ? AND batch_id = ?', req.user.id, batch.id);
  if (enrollment && enrollment.status !== 'rejected') return go(res, '/dashboard');
  const s = getSettings();
  res.page('पेमेंट', V.payPage({ batch, settings: s, upiLink: s.upi_id ? upiLinkFor(s, batch) : '', enrollment }), { active: 'dash' });
});

// The admin's own QR, redrawn from the code inside the picture they uploaded: same payment details, clean and square.
app.get('/pay/custom-qr.svg', async (req, res, next) => {
  try {
    const s = getSettings();
    if (!s.qr_image || !s.qr_data) return res.status(404).end();
    const svg = await QRCode.toString(s.qr_data, { type: 'svg', margin: 2, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } });
    res.type('image/svg+xml').set('Cache-Control', 'no-cache').send(svg);
  } catch (e) { next(e); }
});

// UPI QR with the batch fee filled in. Any UPI app (GPay, PhonePe, Paytm, BHIM) can scan it.
app.get('/pay/qr.svg', async (req, res, next) => {
  try {
    const s = getSettings();
    const batch = q.get('SELECT * FROM batches WHERE id = ?', int(req.query.b));
    if (!batch || !s.upi_id) return res.status(404).end();
    const svg = await QRCode.toString(upiLinkFor(s, batch), { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#12105a', light: '#ffffff' } });
    res.type('image/svg+xml').set('Cache-Control', 'no-cache').send(svg);
  } catch (e) { next(e); }
});

app.post('/enroll', requireUser, withUpload(privateUpload, 'screenshot', '/pay'), (req, res) => {
  const shot = req.file?.filename || null;
  const fail = msg => { removeFile(PRIVATE_DIR, shot); go(res, '/pay', msg, 'err'); };
  const batch = q.get('SELECT * FROM batches WHERE id = ? AND is_open = 1', int(req.body.batch_id));
  if (!batch) return fail('ही बॅच सध्या सुरू नाही');
  const utr = String(req.body.utr || '').trim().replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z0-9\-]{6,40}$/.test(utr)) return fail('कृपया योग्य UTR / Transaction ID लिहा');
  if (shot && !isRealImage(path.join(PRIVATE_DIR, shot))) return fail('ही फाइल फोटो नाही. कृपया स्क्रीनशॉट (JPG/PNG) जोडा');
  if (!shot) return fail('कृपया पेमेंटचा स्क्रीनशॉट (JPG/PNG) जोडा');
  const existing = q.get('SELECT * FROM enrollments WHERE user_id = ? AND batch_id = ?', req.user.id, batch.id);
  if (existing && existing.status !== 'rejected') { removeFile(PRIVATE_DIR, shot); return go(res, '/dashboard'); }
  if (q.get('SELECT 1 FROM enrollments WHERE utr = ? AND id != ?', utr, existing?.id ?? 0)) return fail('हा UTR आधीच वापरला आहे. या पेमेंटचा नवीन UTR लिहा. चूक असल्यास KBP शी संपर्क करा.');
  if (existing) {
    removeFile(PRIVATE_DIR, existing.screenshot);
    q.run("UPDATE enrollments SET status = 'pending', utr = ?, screenshot = ?, admin_note = NULL, created_at = ?, reviewed_at = NULL WHERE id = ?", utr, shot, Date.now(), existing.id);
  } else {
    q.run('INSERT INTO enrollments(user_id, batch_id, utr, screenshot, created_at) VALUES(?, ?, ?, ?, ?)', req.user.id, batch.id, utr, shot, Date.now());
  }
  mail.paymentReceived(req.user, batch, utr);
  mail.adminNewPayment(req.user, batch, utr);
  go(res, '/dashboard', 'पेमेंट तपशील मिळाले. पडताळणीनंतर तुमची बॅच सुरू होईल.');
});

// Loads paper + checks the student may write it. Returns the paper or sends an error.
function examGate(req, res) {
  const paper = q.get('SELECT * FROM papers WHERE id = ?', int(req.params.id));
  if (!paper) { res.fail(404, 'पेपर सापडला नाही'); return null; }
  if (req.user.role !== 'admin' && !isEnrolled(req.user.id, paper.batch_id)) { go(res, '/dashboard', 'हा पेपर देण्यासाठी बॅचमध्ये प्रवेश घ्या', 'err'); return null; }
  return paper;
}

app.get('/exam/:id', requireUser, (req, res) => {
  finalizeExpired();
  const paper = examGate(req, res); if (!paper) return;
  const now = Date.now();
  let attempt = q.get('SELECT * FROM attempts WHERE user_id = ? AND paper_id = ?', req.user.id, paper.id);
  if (attempt && !attempt.submitted_at && now > attempt.deadline + 30_000) attempt = finalizeAttempt(attempt.id);
  if (attempt?.submitted_at) return res.redirect(303, '/result/' + paper.id);
  if (now < paper.starts_at) return go(res, '/dashboard', 'हा पेपर अजून सुरू झालेला नाही', 'err');
  if (now >= paper.ends_at) return go(res, '/dashboard', 'हा पेपर संपला आहे', 'err');
  if (!attempt) {
    const qcount = q.get('SELECT COUNT(*) AS n FROM questions WHERE paper_id = ?', paper.id).n;
    if (!qcount) return res.fail(503, 'प्रश्न अपलोड होत आहेत. एका मिनिटाने पेज रिफ्रेश करा.');
    const deadline = Math.min(now + paper.duration_min * 60e3, paper.ends_at);
    return res.page(paper.title, V.examStart({ paper, qcount, deadline, now }), { active: 'dash' });
  }
  const questions = q.all('SELECT id, text, opt_a, opt_b, opt_c, opt_d FROM questions WHERE paper_id = ? ORDER BY position, id', paper.id);
  res.set('Cache-Control', 'no-store');
  res.page(paper.title, V.examRoom({ paper, attempt, questions, answers: parseAnswers(attempt.answers), now }), { bare: true });
});

app.post('/exam/:id/start', requireUser, (req, res) => {
  const paper = examGate(req, res); if (!paper) return;
  const now = Date.now();
  if (now < paper.starts_at || now >= paper.ends_at) return go(res, '/dashboard', 'हा पेपर सध्या सुरू नाही', 'err');
  const deadline = Math.min(now + paper.duration_min * 60e3, paper.ends_at);
  q.run('INSERT OR IGNORE INTO attempts(user_id, paper_id, started_at, deadline) VALUES(?, ?, ?, ?)', req.user.id, paper.id, now, deadline);
  res.redirect(303, '/exam/' + paper.id);
});

// Autosave (JSON). Only accepts answers for this paper's questions, only before the deadline.
const loadOwnAttempt = req => q.get('SELECT * FROM attempts WHERE id = ? AND user_id = ?', int(req.params.id), req.user.id);
function cleanAnswers(paperId, raw) {
  const ids = new Set(q.all('SELECT id FROM questions WHERE paper_id = ?', paperId).map(r => r.id));
  const out = {};
  if (raw && typeof raw === 'object') for (const [k, v] of Object.entries(raw)) if (ids.has(Number(k)) && ['A', 'B', 'C', 'D'].includes(v)) out[Number(k)] = v;
  return out;
}
function storeAnswers(a, body) {
  const answers = cleanAnswers(a.paper_id, body.answers);
  const tabs = Math.max(a.tab_switches, Math.min(int(body.tabSwitches) || 0, 10000));
  q.run('UPDATE attempts SET answers = ?, tab_switches = ? WHERE id = ? AND submitted_at IS NULL', JSON.stringify(answers), tabs, a.id);
  return answers;
}
app.post('/api/attempts/:id/save', requireUser, (req, res) => {
  const a = loadOwnAttempt(req);
  if (!a) return res.status(404).json({ error: 'not found' });
  if (a.submitted_at) return res.status(409).json({ error: 'submitted' });
  if (Date.now() > a.deadline + 15_000) { finalizeAttempt(a.id); return res.status(409).json({ error: 'time over' }); }
  const answers = storeAnswers(a, req.body);
  res.json({ ok: true, saved: Object.keys(answers).length });
});
app.post('/api/attempts/:id/submit', requireUser, (req, res) => {
  const a = loadOwnAttempt(req);
  if (!a) return res.status(404).json({ error: 'not found' });
  if (!a.submitted_at && Date.now() <= a.deadline + 15_000 && req.body.answers) storeAnswers(a, req.body);
  finalizeAttempt(a.id);
  res.json({ ok: true, next: '/result/' + a.paper_id });
});

app.get('/result/:id', requireUser, (req, res) => {
  finalizeExpired();
  const paper = q.get('SELECT * FROM papers WHERE id = ?', int(req.params.id));
  if (!paper) return res.fail(404, 'पेपर सापडला नाही');
  const attempt = q.get('SELECT * FROM attempts WHERE user_id = ? AND paper_id = ? AND submitted_at IS NOT NULL', req.user.id, paper.id);
  if (!attempt) return go(res, '/dashboard', 'तुम्ही हा पेपर सबमिट केलेला नाही', 'err');
  if (Date.now() < paper.ends_at) return res.page('सबमिट झाले', V.resultPending({ paper }), { active: 'dash' });
  const questions = q.all('SELECT * FROM questions WHERE paper_id = ? ORDER BY position, id', paper.id);
  const board = paperLeaderboard(paper.id);
  const me = board.find(r => r.user_id === req.user.id);
  res.page('निकाल', V.result({ paper, attempt, questions, answers: parseAnswers(attempt.answers), rank: me?.rank ?? '–', participants: board.length }), { active: 'dash' });
});

// ================================================================== admin

const admin = express.Router();
admin.use(requireAdmin);
const adminPage = (res, title, body) => res.page(title, body, { active: 'admin' });

admin.get('/', (req, res) => {
  const batches = q.all(`SELECT b.*,
    (SELECT COUNT(*) FROM enrollments WHERE batch_id = b.id AND status = 'approved') AS approved,
    (SELECT COUNT(*) FROM enrollments WHERE batch_id = b.id AND status = 'pending') AS pending,
    (SELECT COUNT(*) FROM papers WHERE batch_id = b.id) AS papers,
    EXISTS (SELECT 1 FROM enrollments WHERE batch_id = b.id) OR EXISTS (SELECT 1 FROM attempts a JOIN papers p ON p.id = a.paper_id WHERE p.batch_id = b.id) AS in_use
    FROM batches b ORDER BY b.id DESC`);
  const pendingCount = q.get("SELECT COUNT(*) AS n FROM enrollments WHERE status = 'pending'").n;
  adminPage(res, 'Admin', V.adminHome({ batches, pendingCount, months: batchMonths(), demo: findDemo().list }));
});

admin.post('/demo/delete', (req, res) => {
  if (isDemoUser(req.user)) return go(res, '/admin', 'You are logged in as the demo admin. Log in with your own admin account to delete the demo data.', 'err');
  const r = removeDemo();
  go(res, '/admin', 'Demo data deleted. A backup was saved in the data folder.' + (r.upiRemoved ? ' Now set your real UPI ID in Site content, or students cannot pay.' : ''));
});

// This month and the next six, each with its first 4 Sundays that are still to come.
function batchMonths(now = Date.now()) {
  const ist = new Date(now + 5.5 * 3600e3), out = [];
  for (let i = 0; i < 7; i++) {
    const first = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() + i, 1));
    const id = first.toISOString().slice(0, 7);
    const sundays = V.nextSundays(5, Math.max(now, first.getTime() - 5.5 * 3600e3 - 864e5)).filter(s => s.iso.startsWith(id)).slice(0, 4);
    if (sundays.length) out.push({ id, label: first.toLocaleDateString('mr-IN-u-nu-latn', { month: 'long', year: 'numeric', timeZone: 'UTC' }), sundays });
  }
  return out;
}

admin.post('/batches', (req, res) => {
  const month = batchMonths().find(m => m.id === req.body.month);
  const fee = int(req.body.fee), time = String(req.body.time || ''), duration = int(req.body.duration_min);
  if (!month || Number.isNaN(fee) || !/^\d{2}:\d{2}$/.test(time) || !(duration >= 5 && duration <= 300)) return go(res, '/admin', 'Choose the month, fee, start time and duration', 'err');
  const name = String(req.body.name || '').trim().slice(0, 80) || `${month.label} बॅच`;
  if (q.get('SELECT 1 FROM batches WHERE name = ?', name)) return go(res, '/admin', `"${name}" already exists. Open it from the list, or type a different name.`, 'err');
  const id = tx(() => {
    const r = q.run('INSERT INTO batches(name, fee, prize_note, created_at) VALUES(?, ?, ?, ?)', name, fee, String(req.body.prize_note || '').slice(0, 200), Date.now());
    const batchId = Number(r.lastInsertRowid);
    month.sundays.forEach((s, i) => {
      const start = parseIST(`${s.iso}T${time}`);
      q.run('INSERT INTO papers(batch_id, title, starts_at, duration_min, late_min, ends_at, created_at) VALUES(?, ?, ?, ?, 10, ?, ?)',
        batchId, `रविवार पेपर ${i + 1} (${s.label})`, start, duration, start + (duration + 10) * 60e3, Date.now());
    });
    return batchId;
  });
  go(res, '/admin/batch/' + id, `Batch created with ${month.sundays.length} Sunday papers. Now upload the Word file for each one.`);
});

function loadBatch(req, res) {
  const b = q.get('SELECT * FROM batches WHERE id = ?', int(req.params.id));
  if (!b) res.fail(404, 'Batch not found');
  return b;
}

admin.get('/batch/:id', (req, res) => {
  const batch = loadBatch(req, res); if (!batch) return;
  finalizeExpired();
  const papers = q.all(`SELECT p.*, (SELECT COUNT(*) FROM questions WHERE paper_id = p.id) AS qcount,
    (SELECT COUNT(*) FROM attempts WHERE paper_id = p.id AND submitted_at IS NOT NULL) AS submitted,
    (SELECT COUNT(*) FROM attempts WHERE paper_id = p.id) AS started
    FROM papers p WHERE batch_id = ? ORDER BY starts_at`, batch.id);
  const enrollments = q.all(`SELECT e.*, u.name, u.email, u.mobile FROM enrollments e JOIN users u ON u.id = e.user_id
    WHERE e.batch_id = ? ORDER BY CASE e.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END, e.created_at DESC`, batch.id);
  adminPage(res, batch.name, V.adminBatch({ batch, papers, enrollments, now: Date.now(), inUse: batchInUse(batch.id) }));
});

admin.post('/batch/:id', (req, res) => {
  const batch = loadBatch(req, res); if (!batch) return;
  const name = String(req.body.name || '').trim().slice(0, 80);
  const fee = int(req.body.fee);
  if (!name || Number.isNaN(fee)) return go(res, '/admin/batch/' + batch.id, 'Name and fee are required', 'err');
  q.run('UPDATE batches SET name = ?, fee = ?, prize_note = ?, is_open = ? WHERE id = ?', name, fee, String(req.body.prize_note || '').slice(0, 200), req.body.is_open ? 1 : 0, batch.id);
  go(res, '/admin/batch/' + batch.id, 'Saved');
});

admin.post('/batch/:id/delete', (req, res) => {
  const batch = loadBatch(req, res); if (!batch) return;
  if (batchInUse(batch.id) && String(req.body.confirm_name || '').trim() !== batch.name.trim()) {
    return go(res, '/admin/batch/' + batch.id, 'Not deleted: the batch name you typed does not match.', 'err');
  }
  deleteBatch(batch.id);
  go(res, '/admin', `"${batch.name}" deleted. A backup was saved in the data folder.`);
});
const batchInUse = id => !!q.get('SELECT 1 FROM enrollments WHERE batch_id = ?', id) || !!q.get('SELECT 1 FROM attempts a JOIN papers p ON p.id = a.paper_id WHERE p.batch_id = ?', id);

function readPaperForm(body) {
  const title = String(body.title || '').trim().slice(0, 100);
  const starts_at = parseIST(body.starts_at);
  const duration_min = int(body.duration_min), late_min = int(body.late_min);
  const marks_per_q = Number(body.marks_per_q), negative = Number(body.negative);
  if (!title || Number.isNaN(starts_at) || !(duration_min >= 5 && duration_min <= 300) || !(late_min >= 0 && late_min <= 120)
    || !(marks_per_q > 0) || !(negative >= 0)) return null;
  return { title, starts_at, duration_min, late_min, ends_at: starts_at + (duration_min + late_min) * 60e3, marks_per_q, negative, instructions: String(body.instructions || '').slice(0, 1000) };
}

admin.post('/batch/:id/enroll', (req, res) => {
  const batch = loadBatch(req, res); if (!batch) return;
  const u = q.get('SELECT id FROM users WHERE email = ?', String(req.body.email || '').trim().toLowerCase());
  if (!u) return go(res, '/admin/batch/' + batch.id, 'No student with that email. Ask them to register first.', 'err');
  const note = String(req.body.utr || 'ADMIN').trim().slice(0, 40);
  q.run(`INSERT INTO enrollments(user_id, batch_id, status, utr, created_at, reviewed_at) VALUES(?, ?, 'approved', ?, ?, ?)
    ON CONFLICT(user_id, batch_id) DO UPDATE SET status = 'approved', reviewed_at = excluded.reviewed_at`, u.id, batch.id, note, Date.now(), Date.now());
  notifyEnrollment(q.get('SELECT * FROM enrollments WHERE user_id = ? AND batch_id = ?', u.id, batch.id), 'approved');
  go(res, '/admin/batch/' + batch.id, 'Student added');
});

admin.post('/enrollment/:id/:action(approve|reject)', (req, res) => {
  const e = q.get('SELECT * FROM enrollments WHERE id = ?', int(req.params.id));
  if (!e) return res.fail(404, 'Not found');
  const status = req.params.action === 'approve' ? 'approved' : 'rejected';
  const note = String(req.body.note || '').slice(0, 100) || null;
  q.run('UPDATE enrollments SET status = ?, admin_note = ?, reviewed_at = ? WHERE id = ?', status, note, Date.now(), e.id);
  notifyEnrollment(e, status, note);
  let back = null;
  try { back = new URL(req.get('referer')).pathname; } catch { /* no referer */ }
  go(res, back && back.startsWith('/admin') ? back : '/admin/payments', `Enrollment ${status}`);
});

admin.get('/payments', (req, res) => {
  const base = `SELECT e.*, u.name, u.email, u.mobile, b.name AS batch_name FROM enrollments e JOIN users u ON u.id = e.user_id JOIN batches b ON b.id = e.batch_id`;
  const pending = q.all(`${base} WHERE e.status = 'pending' ORDER BY e.created_at`);
  const recent = q.all(`${base} WHERE e.status != 'pending' ORDER BY e.reviewed_at DESC LIMIT 50`);
  adminPage(res, 'Payments', V.adminPayments({ pending, recent }));
});

// Payment screenshots are private: only admins can open them.
admin.get('/screenshot/:file', (req, res) => {
  const f = String(req.params.file);
  if (!/^[a-f0-9]{24}\.(jpg|png|webp)$/.test(f)) return res.status(404).end();
  res.set('Cache-Control', 'private, no-store');
  res.sendFile(path.join(PRIVATE_DIR, f), err => { if (err && !res.headersSent) res.status(404).end(); });
});

function loadPaper(req, res) {
  const p = q.get('SELECT * FROM papers WHERE id = ?', int(req.params.id));
  if (!p) res.fail(404, 'Paper not found');
  return p;
}
function renderAdminPaper(req, res, paper, extra = {}) {
  finalizeExpired();
  const batch = q.get('SELECT * FROM batches WHERE id = ?', paper.batch_id);
  const questions = q.all('SELECT * FROM questions WHERE paper_id = ? ORDER BY position, id', paper.id);
  const ranked = new Map(paperLeaderboard(paper.id).map(r => [r.user_id, r.rank]));
  const attempts = q.all(`SELECT a.*, u.name, u.email FROM attempts a JOIN users u ON u.id = a.user_id WHERE a.paper_id = ?
    ORDER BY a.submitted_at IS NULL DESC, a.score DESC, (a.submitted_at - a.started_at)`, paper.id).map(a => ({ ...a, rank: ranked.get(a.user_id) }));
  adminPage(res, paper.title, V.adminPaper({ paper, batch, questions, attempts, now: Date.now(), ...extra }));
}

admin.get('/paper/:id', (req, res) => { const p = loadPaper(req, res); if (p) renderAdminPaper(req, res, p); });

admin.post('/paper/:id', (req, res) => {
  const paper = loadPaper(req, res); if (!paper) return;
  const p = readPaperForm(req.body);
  if (!p) return go(res, '/admin/paper/' + paper.id, 'Please fill all paper fields correctly', 'err');
  tx(() => {
    q.run('UPDATE papers SET title=?, starts_at=?, duration_min=?, late_min=?, ends_at=?, marks_per_q=?, negative=?, instructions=? WHERE id=?',
      p.title, p.starts_at, p.duration_min, p.late_min, p.ends_at, p.marks_per_q, p.negative, p.instructions, paper.id);
    rescorePaper(paper.id);
  });
  go(res, '/admin/paper/' + paper.id, 'Saved');
});

admin.post('/paper/:id/delete', (req, res) => {
  const paper = loadPaper(req, res); if (!paper) return;
  if (q.get('SELECT 1 FROM attempts WHERE paper_id = ?', paper.id)) return go(res, '/admin/paper/' + paper.id, 'Cannot delete: students have attempted it', 'err');
  q.run('DELETE FROM papers WHERE id = ?', paper.id);
  go(res, '/admin/batch/' + paper.batch_id, 'Paper deleted');
});

admin.post('/paper/:id/questions', (req, res) => {
  const paper = loadPaper(req, res); if (!paper) return;
  const paste = String(req.body.paste || '');
  const { questions, errors } = parseQuestions(paste);
  if (!questions.length && !errors.length) errors.push('No questions found');
  if (errors.length) return renderAdminPaper(req, res, paper, { paste, errors });
  if (req.body.replace && hasAttempts(paper.id)) return renderAdminPaper(req, res, paper, { paste, errors: [NO_REPLACE] });
  addQuestions(paper.id, questions, !!req.body.replace);
  go(res, '/admin/paper/' + paper.id, `${questions.length} question(s) saved`);
});

const NO_REPLACE = 'Cannot replace questions: students have already attempted this paper. Untick "Replace" to add instead.';
const hasAttempts = paperId => !!q.get('SELECT 1 FROM attempts WHERE paper_id = ?', paperId);
function addQuestions(paperId, questions, replace) {
  tx(() => {
    if (replace) q.run('DELETE FROM questions WHERE paper_id = ?', paperId);
    let pos = q.get('SELECT COALESCE(MAX(position), 0) AS m FROM questions WHERE paper_id = ?', paperId).m;
    for (const x of questions) q.run('INSERT INTO questions(paper_id, position, text, opt_a, opt_b, opt_c, opt_d, correct, explanation) VALUES(?,?,?,?,?,?,?,?,?)',
      paperId, ++pos, x.text, x.a, x.b, x.c, x.d, x.correct, x.explanation || null);
    rescorePaper(paperId);
  });
}

// ---- Word upload: read the file -> admin checks and edits every question -> save
function renderReview(res, paper, data) {
  const existing = q.get('SELECT COUNT(*) AS n FROM questions WHERE paper_id = ?', paper.id).n;
  adminPage(res, 'Check questions', V.adminImportReview({ paper, existing, attempted: hasAttempts(paper.id), started: Date.now() >= paper.starts_at, ...data }));
}

const withWord = back => (req, res, next) => wordUpload.single('doc')(req, res, err => {
  if (!err) return next();
  go(res, back + int(req.params.id), err.code === 'LIMIT_FILE_SIZE' ? 'The Word file is larger than 20 MB. Remove pictures from it and try again.' : 'Upload failed. Please try again.', 'err');
});
// Returns the questions, or { error } with a message for the admin.
function readWord(file) {
  let r;
  try { r = importDocx(file.buffer); } catch (e) {
    if (!(e instanceof WordError)) console.error('[word import]', e);
    return { error: e instanceof WordError ? e.message : 'This Word file could not be read. Save it again as .docx and try again.' };
  }
  if (!r.questions.length) return { error: [...r.warnings, 'No questions with options were found in this file. Compare it with the sample Word file.'].join(' ') };
  return r;
}

admin.post('/paper/:id/import', withWord('/admin/paper/'), (req, res) => {
  const paper = loadPaper(req, res); if (!paper) return;
  const back = '/admin/paper/' + paper.id;
  if (!req.file) return go(res, back, 'Choose a Word file first', 'err');
  const r = readWord(req.file);
  if (r.error) return go(res, back, r.error, 'err');
  renderReview(res, paper, r);
});

// "+ Add paper": details and Word file together. The paper is created only if the file can be read.
admin.post('/batch/:id/papers', withWord('/admin/batch/'), (req, res) => {
  const batch = loadBatch(req, res); if (!batch) return;
  const back = '/admin/batch/' + batch.id;
  const p = readPaperForm(req.body);
  if (!p) return go(res, back, 'Please fill all paper fields correctly', 'err');
  const r = req.file ? readWord(req.file) : null;
  if (r?.error) return go(res, back, 'The paper was not added. ' + r.error, 'err');
  const id = Number(q.run('INSERT INTO papers(batch_id, title, starts_at, duration_min, late_min, ends_at, marks_per_q, negative, instructions, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
    batch.id, p.title, p.starts_at, p.duration_min, p.late_min, p.ends_at, p.marks_per_q, p.negative, p.instructions, Date.now()).lastInsertRowid);
  if (!r) return go(res, back, 'Paper added. Now upload its Word file.');
  renderReview(res, q.get('SELECT * FROM papers WHERE id = ?', id), r);
});

const field = (v, i) => String((Array.isArray(v) ? v[i] : i === 0 ? v : '') ?? '').replace(/\r\n?/g, '\n').trim();
const readQuestion = (b, i = 0) => ({
  text: field(b.text, i), a: field(b.a, i), b: field(b.b, i), c: field(b.c, i), d: field(b.d, i),
  correct: field(b.correct, i), explanation: field(b.explanation, i),
});
function questionIssues(x) {
  const issues = [];
  if (!x.text) issues.push('Question text is missing.');
  const missing = ['a', 'b', 'c', 'd'].filter(k => !x[k]).map(k => k.toUpperCase());
  if (missing.length) issues.push(`Option ${missing.join(', ')} is missing.`);
  if (!['A', 'B', 'C', 'D'].includes(x.correct)) issues.push('Choose the correct answer.');
  return issues;
}

admin.post('/paper/:id/import/save', (req, res) => {
  const paper = loadPaper(req, res); if (!paper) return;
  const n = req.body.text === undefined ? 0 : [].concat(req.body.text).length;
  if (!n) return go(res, '/admin/paper/' + paper.id, 'No questions to save', 'err');
  const questions = Array.from({ length: n }, (_, i) => readQuestion(req.body, i)).map(x => ({ ...x, issues: questionIssues(x) }));
  const errors = questions.some(x => x.issues.length) ? ['Nothing was saved yet. Fix the questions marked in red.'] : [];
  if (req.body.replace && hasAttempts(paper.id)) errors.push(NO_REPLACE);
  if (errors.length) return renderReview(res, paper, { questions, errors, replace: !!req.body.replace });
  addQuestions(paper.id, questions, !!req.body.replace);
  go(res, '/admin/batch/' + paper.batch_id, `${paper.title}: ${n} question(s) saved`);
});

admin.get('/question/:id/edit', (req, res) => {
  const qu = q.get('SELECT * FROM questions WHERE id = ?', int(req.params.id));
  if (!qu) return res.fail(404, 'Not found');
  renderEdit(res, qu, { text: qu.text, a: qu.opt_a, b: qu.opt_b, c: qu.opt_c, d: qu.opt_d, correct: qu.correct, explanation: qu.explanation || '', issues: [] });
});
function renderEdit(res, qu, x) {
  const paper = q.get('SELECT * FROM papers WHERE id = ?', qu.paper_id);
  adminPage(res, 'Edit question', V.adminQuestionEdit({ paper, id: qu.id, x, attempted: hasAttempts(paper.id) }));
}
admin.post('/question/:id/edit', (req, res) => {
  const qu = q.get('SELECT * FROM questions WHERE id = ?', int(req.params.id));
  if (!qu) return res.fail(404, 'Not found');
  const x = readQuestion(req.body);
  x.issues = questionIssues(x);
  if (x.issues.length) return renderEdit(res, qu, x);
  tx(() => {
    q.run('UPDATE questions SET text=?, opt_a=?, opt_b=?, opt_c=?, opt_d=?, correct=?, explanation=? WHERE id=?', x.text, x.a, x.b, x.c, x.d, x.correct, x.explanation || null, qu.id);
    rescorePaper(qu.paper_id);
  });
  go(res, '/admin/paper/' + qu.paper_id, 'Question updated');
});

admin.post('/question/:id/answer', (req, res) => {
  const qu = q.get('SELECT * FROM questions WHERE id = ?', int(req.params.id));
  if (!qu || !['A', 'B', 'C', 'D'].includes(req.body.correct)) return res.fail(400, 'Bad request');
  tx(() => { q.run('UPDATE questions SET correct = ? WHERE id = ?', req.body.correct, qu.id); rescorePaper(qu.paper_id); });
  go(res, '/admin/paper/' + qu.paper_id, 'Answer updated and all attempts re-scored');
});

admin.post('/question/:id/delete', (req, res) => {
  const qu = q.get('SELECT * FROM questions WHERE id = ?', int(req.params.id));
  if (!qu) return res.fail(404, 'Not found');
  tx(() => { q.run('DELETE FROM questions WHERE id = ?', qu.id); rescorePaper(qu.paper_id); });
  go(res, '/admin/paper/' + qu.paper_id, 'Question deleted');
});

admin.get('/users', (req, res) => {
  const search = String(req.query.q || '').trim();
  const like = `%${search}%`;
  const users = q.all("SELECT * FROM users WHERE (? = '' OR name LIKE ? OR email LIKE ? OR mobile LIKE ?) ORDER BY id DESC LIMIT 200", search, like, like, like);
  adminPage(res, 'Students', V.adminUsers({ users, search }));
});

admin.post('/user/:id/password', (req, res) => {
  const pw = String(req.body.password || '');
  const id = int(req.params.id);
  const target = q.get('SELECT * FROM users WHERE id = ?', id);
  if (!target) return res.fail(404, 'Not found');
  const error = passwords.problem(pw, target, minLength(target.role), 'en');
  if (error) return go(res, '/admin/users', `${target.name}: ${error}`, 'err');
  tx(() => {
    q.run('UPDATE users SET pass_hash = ? WHERE id = ?', hashPassword(pw), id);
    q.run('DELETE FROM sessions WHERE user_id = ?', id);
  });
  if (q.get('SELECT 1 FROM users WHERE id = ?', id)) inbox.notify(id, PASSWORD_CHANGED);
  go(res, '/admin/users', 'Password updated. Tell the student their new password.');
});

// ---------- winners ----------
admin.get('/winners', (req, res) => adminPage(res, 'Winners', V.adminWinners({ winners: q.all('SELECT * FROM winners ORDER BY position, id DESC') })));

admin.post('/winners', withUpload(publicUpload, 'photo', '/admin/winners'), (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 80);
  if (!name) { removeFile(UPLOAD_DIR, req.file?.filename); return go(res, '/admin/winners', 'Name is required', 'err'); }
  const t = k => String(req.body[k] || '').trim().slice(0, 100) || null;
  q.run('INSERT INTO winners(name, title, score, prize, photo, position, created_at) VALUES(?, ?, ?, ?, ?, ?, ?)',
    name, t('title'), t('score'), t('prize'), req.file?.filename || null, Number.parseInt(req.body.position, 10) || 0, Date.now());
  go(res, '/admin/winners', 'Winner added to the home page');
});

admin.post('/winners/:id/delete', (req, res) => {
  const w = q.get('SELECT * FROM winners WHERE id = ?', int(req.params.id));
  if (w) { q.run('DELETE FROM winners WHERE id = ?', w.id); removeFile(UPLOAD_DIR, w.photo); }
  go(res, '/admin/winners', 'Winner removed');
});

// ---------- site content ----------
admin.get('/content', (req, res) => adminPage(res, 'Site content', V.adminContent({ settings: getSettings() })));

admin.post('/content', (req, res) => {
  for (const [, fields] of V.CONTENT_GROUPS) {
    for (const [k, , type] of fields) {
      let v = String(req.body[k] ?? '').replace(/\r\n/g, '\n').trim().slice(0, type.startsWith('textarea') ? 5000 : 300);
      if (k === 'instagram_url' && v && !/^https:\/\//i.test(v)) v = 'https://' + v.replace(/^https?:\/\//i, '');
      setSetting(k, v);
    }
  }
  go(res, '/admin/content', 'Saved. The website is updated.');
});

admin.post('/content/qr', withUpload(publicUpload, 'qr', '/admin/content'), (req, res) => {
  if (!req.file) return go(res, '/admin/content', 'Please choose a JPG or PNG image', 'err');
  removeFile(UPLOAD_DIR, getSettings().qr_image);
  setSetting('qr_image', req.file.filename);
  setSetting('qr_data', ''); // filled in by public/qr-admin.js when the page opens
  go(res, '/admin/content', 'QR picture uploaded');
});

admin.post('/content/qr/data', (req, res) => {
  const data = String(req.body?.data || '');
  if (!getSettings().qr_image || data.length > 800 || !/^upi:\/\/pay\?/i.test(data)) return res.status(400).end();
  setSetting('qr_data', data);
  res.status(204).end();
});

admin.post('/content/qr/delete', (req, res) => {
  removeFile(UPLOAD_DIR, getSettings().qr_image);
  setSetting('qr_image', '');
  setSetting('qr_data', '');
  go(res, '/admin/content', 'Custom QR removed. The automatic QR is used now.');
});

// ---------- messages to students ----------
admin.get('/messages', (req, res) => renderMessages(res));
function renderMessages(res, extra = {}) {
  adminPage(res, 'Messages', V.adminMessages({
    sent: q.all('SELECT b.*, (SELECT COUNT(*) FROM notifications WHERE broadcast_id = b.id AND read_at IS NOT NULL) AS seen FROM broadcasts b ORDER BY id DESC LIMIT 50'),
    students: q.get("SELECT COUNT(*) AS n FROM users WHERE role != 'admin'").n,
    batches: q.all("SELECT b.id, b.name, (SELECT COUNT(*) FROM enrollments WHERE batch_id = b.id AND status = 'approved') AS n FROM batches b ORDER BY b.id DESC"),
    ...extra,
  }));
}
admin.post('/messages', (req, res) => {
  const v = { to: String(req.body.to || ''), email: String(req.body.email || '').trim().toLowerCase(), title: String(req.body.title || '').trim().slice(0, 100), body: String(req.body.body || '').replace(/\r\n?/g, '\n').trim().slice(0, 2000) };
  let ids = [], audience = '', error = '';
  const batch = v.to.startsWith('batch:') ? q.get('SELECT * FROM batches WHERE id = ?', int(v.to.slice(6))) : null;
  if (v.to === 'all') { ids = q.all("SELECT id FROM users WHERE role != 'admin'"); audience = 'All students'; }
  else if (batch) { ids = q.all("SELECT user_id AS id FROM enrollments WHERE batch_id = ? AND status = 'approved'", batch.id); audience = batch.name; }
  else if (v.to === 'one') { ids = q.all('SELECT id FROM users WHERE email = ?', v.email); audience = v.email; if (!ids.length) error = 'No student is registered with that email.'; }
  else error = 'Choose who should get the message.';
  if (!error && (!v.title || !v.body)) error = 'Write a title and a message.';
  if (!error && !ids.length) error = 'There are no students in that group yet.';
  if (error) return renderMessages(res, { values: v, error });
  inbox.broadcast({ userIds: ids.map(x => x.id), audience, title: v.title, body: v.body });
  go(res, '/admin/messages', `Message sent to ${ids.length} student(s)`);
});
admin.post('/messages/:id/delete', (req, res) => {
  q.run('DELETE FROM broadcasts WHERE id = ?', int(req.params.id));
  go(res, '/admin/messages', 'Message removed from every inbox');
});

// ---------- emails ----------
admin.get('/emails', async (req, res) => {
  const stats = Object.fromEntries(q.all('SELECT status, COUNT(*) AS n FROM email_outbox GROUP BY status').map(r => [r.status, r.n]));
  const recent = q.all('SELECT id, to_email, subject, status, attempts, last_error, created_at, sent_at FROM email_outbox ORDER BY id DESC LIMIT 100');
  const check = req.query.check ? await mail.verifyConnection() : null;
  adminPage(res, 'Emails', V.adminEmails({ configured: mail.CONFIGURED, via: mail.VIA, from: mail.FROM, siteUrl: mail.SITE_URL, previewDir: mail.PREVIEW_DIR, stats, recent, check, me: req.user.email }));
});
admin.post('/emails/test', (req, res) => {
  const to = String(req.body.to || '').trim().toLowerCase();
  if (!EMAIL_RE.test(to)) return go(res, '/admin/emails', 'Enter a valid email', 'err');
  mail.testEmail(to);
  mail.sendPending().catch(() => {});
  go(res, '/admin/emails', `Test email queued to ${to}. Refresh in a few seconds to see its status.`);
});
admin.get('/emails/:id/view', (req, res) => {
  const m = q.get('SELECT html FROM email_outbox WHERE id = ?', int(req.params.id));
  if (!m) return res.fail(404, 'Not found');
  res.set({ 'Cache-Control': 'no-store', 'Content-Security-Policy': "script-src 'none'" }).type('html').send(m.html);
});
admin.post('/emails/:id/retry', (req, res) => {
  q.run("UPDATE email_outbox SET status = 'pending', attempts = 0, next_try_at = ? WHERE id = ? AND status = 'failed'", Date.now(), int(req.params.id));
  go(res, '/admin/emails', 'Will retry shortly');
});

app.use('/admin', admin);

app.use((req, res) => res.fail(404, 'पेज सापडले नाही'));
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  console.error(err);
  res.status(500).send('Something went wrong. Please try again.');
});

// Clean up expired sessions and auto-submit timed-out attempts every minute.
setInterval(() => {
  try { q.run('DELETE FROM sessions WHERE expires_at < ?', Date.now()); finalizeExpired(); } catch (e) { console.error(e); }
}, 60_000).unref();

app.listen(PORT, () => {
  console.log(`KBP Online Exam running on http://localhost:${PORT}`);
  mail.start();
});
