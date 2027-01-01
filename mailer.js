// Email: a queue in the database + a background sender with retries.
//
// Works with any SMTP provider (Brevo, Amazon SES, Resend, Zoho, Gmail app password …).
// Configure in app/.env — see .env.example. If SMTP_HOST is not set, nothing is sent:
// emails are written to data/mail-preview/*.html instead, so you can check them locally.
const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');
const { q, DATA_DIR, fmtIST, batchLeaderboard, paperLeaderboard, finalizeExpired } = require('./db');
const { notify, texts } = require('./inbox');

// Render tells the site its own public address, so links in emails work there without any setting.
const SITE_URL = (process.env.SITE_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/+$/, '');
const FROM = process.env.MAIL_FROM || 'KBP Maharashtra <no-reply@example.com>';
const REPLY_TO = process.env.MAIL_REPLY_TO || undefined;
// Two ways to send: BREVO_API_KEY (over HTTPS; works on hosts that block email ports, such as Render's free plan) or SMTP.
const BREVO_KEY = (process.env.BREVO_API_KEY || '').trim();
const BREVO_URL = process.env.BREVO_API_URL || 'https://api.brevo.com/v3';
const CONFIGURED = !!(BREVO_KEY || process.env.SMTP_HOST);
const VIA = BREVO_KEY ? 'Brevo' : process.env.SMTP_HOST || '';
const PREVIEW_DIR = path.join(DATA_DIR, 'mail-preview');
const MAX_ATTEMPTS = 6;
const PER_RUN = Number(process.env.MAIL_PER_MINUTE) || 60; // stay under provider rate limits

let transport = null;
if (CONFIGURED && !BREVO_KEY) {
  const port = Number(process.env.SMTP_PORT) || 587;
  transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
} else if (!CONFIGURED) {
  fs.mkdirSync(PREVIEW_DIR, { recursive: true });
}

// The logo travels inside each email (as an inline attachment), so it shows even when the website's
// address cannot be reached by the mail app, e.g. while the site runs on localhost.
const LOGO_URL = `${SITE_URL}/static/logo-96.png`;
const LOGO_FILE = path.join(__dirname, 'public', 'logo-96.png');
function withLogo(html) {
  if (!html.includes(LOGO_URL) || !fs.existsSync(LOGO_FILE)) return { html };
  return {
    html: html.replaceAll(LOGO_URL, 'cid:logo@kbp'),
    attachments: [{ filename: 'kbp-logo.png', path: LOGO_FILE, cid: 'logo@kbp', contentType: 'image/png', contentDisposition: 'inline' }],
  };
}

const h = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sc = n => (n == null ? '–' : Number.isInteger(n) ? String(n) : Number(n).toFixed(2));

const address = s => { const m = String(s).match(/^\s*"?(.*?)"?\s*<([^>]+)>\s*$/); return m ? { name: m[1] || undefined, email: m[2].trim() } : { email: String(s).trim() }; };

async function brevo(method, route, body) {
  const r = await fetch(BREVO_URL + route, {
    method, signal: AbortSignal.timeout(20_000),
    headers: { 'api-key': BREVO_KEY, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Brevo ${r.status}: ${j.message || j.code || 'request refused'}`);
  return j;
}

function deliver(m) {
  if (!BREVO_KEY) return transport.sendMail({ from: FROM, replyTo: REPLY_TO, to: m.to_email, subject: m.subject, text: m.text, ...withLogo(m.html) });
  // The logo is loaded from the website here, because the site is online when this is used.
  return brevo('POST', '/smtp/email', {
    sender: address(FROM), to: [{ email: m.to_email }], ...(REPLY_TO ? { replyTo: address(REPLY_TO) } : {}),
    subject: m.subject, htmlContent: m.html, textContent: m.text,
  });
}

// ---------------------------------------------------------------- queue

/** Adds an email to the queue. Returns false if one with the same dedupe key already exists. */
function queue({ to, subject, html, text, key = null }) {
  if (!to) return false;
  const r = q.run(`INSERT OR IGNORE INTO email_outbox(dedupe_key, to_email, subject, html, text, next_try_at, created_at)
    VALUES(?, ?, ?, ?, ?, ?, ?)`, key, String(to).toLowerCase(), subject, html, text, Date.now(), Date.now());
  return r.changes > 0;
}

let running = false;
async function sendPending() {
  if (running) return;
  running = true;
  try {
    const rows = q.all("SELECT * FROM email_outbox WHERE status = 'pending' AND next_try_at <= ? ORDER BY id LIMIT ?", Date.now(), PER_RUN);
    for (const m of rows) {
      if (!CONFIGURED) {
        fs.writeFileSync(path.join(PREVIEW_DIR, `${m.id}-${m.to_email.replace(/[^a-z0-9@._-]/gi, '_')}.html`),
          `<!-- To: ${h(m.to_email)} | Subject: ${h(m.subject)} -->\n${m.html}`);
        q.run("UPDATE email_outbox SET status = 'preview', sent_at = ? WHERE id = ?", Date.now(), m.id);
        continue;
      }
      try {
        await deliver(m);
        q.run("UPDATE email_outbox SET status = 'sent', sent_at = ?, attempts = attempts + 1, last_error = NULL WHERE id = ?", Date.now(), m.id);
      } catch (e) {
        const attempts = m.attempts + 1;
        const backoff = Math.min(60, 2 ** attempts) * 60e3; // 2, 4, 8 … minutes, max 1 hour
        q.run('UPDATE email_outbox SET attempts = ?, last_error = ?, next_try_at = ?, status = ? WHERE id = ?',
          attempts, String(e.message || e).slice(0, 300), Date.now() + backoff, attempts >= MAX_ATTEMPTS ? 'failed' : 'pending', m.id);
        console.error(`[mail] send to ${m.to_email} failed (attempt ${attempts}):`, e.message);
      }
    }
  } finally {
    running = false;
  }
}

async function verifyConnection() {
  if (!CONFIGURED) return { ok: false, msg: 'Email is not set up (preview mode).' };
  if (BREVO_KEY) {
    const from = address(FROM).email.toLowerCase();
    try {
      const { senders = [] } = await brevo('GET', '/senders');
      const s = senders.find(x => String(x.email).toLowerCase() === from);
      if (s?.active) return { ok: true, msg: `Connected to Brevo. ${from} is a verified sender.` };
      return { ok: false, msg: `The Brevo key works, but ${from} is not a verified sender there. In Brevo, add it under Senders and click the link in the email they send. Also check MAIL_FROM.` };
    } catch (e) {
      const m = String(e.message || e);
      return { ok: false, msg: /\b401\b/.test(m) ? `${m}. Check BREVO_API_KEY (it must be an API key, not an SMTP key), and check Security > Authorized IPs in Brevo.` : m };
    }
  }
  try { await transport.verify(); return { ok: true, msg: 'Connected to ' + process.env.SMTP_HOST }; }
  catch (e) { return { ok: false, msg: String(e.message || e) }; }
}

// ---------------------------------------------------------------- template

function layout({ preheader = '', heading, bodyHtml, cta, footNote = '' }) {
  const button = cta ? `
    <tr><td style="padding:8px 0 4px">
      <a href="${h(cta.url)}" style="display:inline-block;background:#f5b301;color:#0a0936;font-weight:700;font-size:16px;text-decoration:none;padding:13px 26px;border-radius:10px">${h(cta.label)}</a>
    </td></tr>` : '';
  return `<!DOCTYPE html><html lang="mr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(heading)}</title></head>
<body style="margin:0;padding:0;background:#f5f6fb;font-family:'Mukta','Nirmala UI','Noto Sans Devanagari',Arial,sans-serif;color:#0f1437">
<span style="display:none;max-height:0;overflow:hidden;opacity:0">${h(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f6fb;padding:24px 12px"><tr><td align="center">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e5e7f0">
    <tr><td style="background:#12105a;padding:18px 22px">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>
        <td style="padding-right:12px"><img src="${LOGO_URL}" width="44" height="44" alt="KBP" style="display:block;border-radius:50%"></td>
        <td><div style="color:#ffffff;font-size:17px;font-weight:800">KBP Maharashtra</div><div style="color:#ffd257;font-size:13px;font-weight:600">कोण बनणार पोलीस</div></td>
      </tr></table>
    </td></tr>
    <tr><td style="padding:26px 24px 8px">
      <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;color:#12105a">${h(heading)}</h1>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        <tr><td style="font-size:16px;line-height:1.65;color:#0f1437">${bodyHtml}</td></tr>
        ${button}
      </table>
    </td></tr>
    <tr><td style="padding:18px 24px 24px;font-size:13px;line-height:1.6;color:#5b6178;border-top:1px solid #eef0f6">
      ${footNote ? footNote + '<br>' : ''}
      हा ईमेल तुम्हाला KBP Maharashtra ऑनलाइन परीक्षेत तुमच्या खात्यामुळे आला आहे.<br>
      <a href="${SITE_URL}" style="color:#1f1a8a">${h(SITE_URL.replace(/^https?:\/\//, ''))}</a>
    </td></tr>
  </table>
</td></tr></table>
</body></html>`;
}

const p = s => `<p style="margin:0 0 12px">${s}</p>`;
const box = rows => `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;background:#f5f6fb;border-radius:12px;margin:4px 0 16px">${rows.map(([k, v]) => `<tr><td style="padding:8px 14px;color:#5b6178;font-size:14px">${k}</td><td style="padding:8px 14px;font-weight:700;text-align:right">${v}</td></tr>`).join('')}</table>`;

// Plain-text version from the HTML body (for spam filters and basic mail apps).
const toText = html => html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|tr|h1)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\n{3,}/g, '\n\n').trim();

function build(opts) {
  const html = layout(opts);
  const text = `${opts.heading}\n\n${toText(opts.bodyHtml)}${opts.cta ? `\n\n${opts.cta.label}: ${opts.cta.url}` : ''}\n\n— KBP Maharashtra\n${SITE_URL}`;
  return { html, text };
}

// ---------------------------------------------------------------- the emails

function welcome(user) {
  notify(user.id, { title: 'KBP ऑनलाइन परीक्षेत स्वागत आहे', body: 'तुमचे खाते तयार झाले आहे. बॅचमध्ये प्रवेश घेण्यासाठी शुल्क भरा आणि UTR नंबर व स्क्रीनशॉट पाठवा.', url: '/dashboard', key: `welcome:${user.id}` });
  const m = build({
    preheader: 'तुमचे KBP ऑनलाइन परीक्षा खाते तयार झाले आहे.',
    heading: `स्वागत आहे, ${user.name}!`,
    bodyHtml: p('तुमचे KBP Maharashtra ऑनलाइन परीक्षा खाते तयार झाले आहे.')
      + p('मासिक बॅचमध्ये प्रवेश घेण्यासाठी बॅच शुल्क UPI ने भरा आणि UTR नंबर व स्क्रीनशॉट पाठवा. पडताळणीनंतर तुम्ही रविवारचे पेपर देऊ शकाल.'),
    cta: { label: 'माझ्या परीक्षा पहा', url: `${SITE_URL}/dashboard` },
  });
  return queue({ to: user.email, subject: 'KBP ऑनलाइन परीक्षेत स्वागत आहे', key: `welcome:${user.id}`, ...m });
}

function paymentReceived(user, batch, utr) {
  notify(user.id, { title: 'पेमेंट तपशील मिळाले', body: `${batch.name}: तुमचे पेमेंट तपशील मिळाले (UTR: ${utr}). KBP टीम पेमेंट तपासून तुमची बॅच सुरू करेल.`, url: '/dashboard', key: `payrecv:${user.id}:${batch.id}:${utr}` });
  const m = build({
    preheader: 'तुमचे पेमेंट तपशील मिळाले. पडताळणी सुरू आहे.',
    heading: 'पेमेंट तपशील मिळाले',
    bodyHtml: p(`नमस्कार ${h(user.name)},`) + p('तुमचे पेमेंट तपशील आम्हाला मिळाले आहेत. KBP टीम पेमेंट तपासून तुमची बॅच सुरू करेल.')
      + box([['बॅच', h(batch.name)], ['रक्कम', `₹${batch.fee}`], ['UTR', h(utr)]]),
    cta: { label: 'स्थिती पहा', url: `${SITE_URL}/dashboard` },
  });
  return queue({ to: user.email, subject: `पेमेंट तपशील मिळाले · ${batch.name}`, key: `payrecv:${user.id}:${batch.id}:${utr}`, ...m });
}

function paymentApproved(user, batch, papers) {
  notify(user.id, texts.approved(batch.name));
  const sched = papers.length
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;background:#f5f6fb;border-radius:12px;margin:4px 0 16px">${papers.map(x =>
      `<tr><td style="padding:9px 14px;border-bottom:1px solid #e9ebf3"><b style="color:#12105a">${h(x.title)}</b><br><span style="color:#5b6178;font-size:14px">${h(fmtIST(x.starts_at))}</span></td></tr>`).join('')}</table>`
    : p('पेपरचे वेळापत्रक लवकरच जाहीर होईल.');
  const m = build({
    preheader: 'तुमचा बॅच प्रवेश निश्चित झाला आहे.',
    heading: 'प्रवेश निश्चित! ✅',
    bodyHtml: p(`नमस्कार ${h(user.name)},`) + p(`तुमचे पेमेंट मंजूर झाले आहे. <b>${h(batch.name)}</b> मध्ये तुमचा प्रवेश निश्चित झाला.`)
      + p('<b>पेपरचे वेळापत्रक:</b>') + sched
      + p('पेपर सुरू होण्याच्या वेळी वेबसाइटवर लॉगिन करा आणि "परीक्षा सुरू करा" बटण दाबा. पेपरच्या आधी आम्ही तुम्हाला आठवण ईमेल पाठवू.'),
    cta: { label: 'माझ्या परीक्षा', url: `${SITE_URL}/dashboard` },
  });
  return queue({ to: user.email, subject: `प्रवेश निश्चित · ${batch.name}`, key: `approved:${user.id}:${batch.id}`, ...m });
}

function paymentRejected(user, batch, note, enrollmentId) {
  notify(user.id, texts.rejected(batch.name, note));
  const m = build({
    preheader: 'तुमचे पेमेंट पडताळता आले नाही.',
    heading: 'पेमेंट पडताळता आले नाही',
    bodyHtml: p(`नमस्कार ${h(user.name)},`) + p(`<b>${h(batch.name)}</b> साठी पाठवलेले पेमेंट तपशील आम्हाला पडताळता आले नाहीत.`)
      + (note ? box([['कारण', h(note)]]) : '')
      + p('कृपया UTR नंबर व स्क्रीनशॉट तपासून पुन्हा पाठवा. पैसे कापले गेले असल्यास KBP शी संपर्क करा.'),
    cta: { label: 'पुन्हा पाठवा', url: `${SITE_URL}/pay` },
  });
  return queue({ to: user.email, subject: `पेमेंट पडताळणी अयशस्वी · ${batch.name}`, key: `rejected:${enrollmentId}:${Date.now()}`, ...m });
}

function passwordReset(user, token) {
  const url = `${SITE_URL}/reset?token=${token}`;
  const m = build({
    preheader: 'पासवर्ड बदलण्यासाठी लिंक (1 तास वैध).',
    heading: 'पासवर्ड रीसेट करा',
    bodyHtml: p(`नमस्कार ${h(user.name)},`) + p('तुमच्या खात्याचा पासवर्ड बदलण्याची विनंती आम्हाला मिळाली. खालील बटणावर क्लिक करून नवीन पासवर्ड ठेवा.')
      + p('<b>ही लिंक 1 तासासाठीच वैध आहे</b> आणि एकदाच वापरता येते.'),
    cta: { label: 'नवीन पासवर्ड ठेवा', url },
    footNote: 'तुम्ही ही विनंती केली नसेल तर हा ईमेल दुर्लक्षित करा. तुमचा पासवर्ड बदलणार नाही.',
  });
  return queue({ to: user.email, subject: 'KBP पासवर्ड रीसेट', ...m }); // no dedupe: each request gets its own link
}

function paperReminder(user, paper) {
  notify(user.id, { kind: 'clock', title: `आज पेपर आहे: ${paper.title}`, body: `पेपर ${fmtIST(paper.starts_at)} वाजता सुरू होईल. कालावधी ${paper.duration_min} मिनिटे. वेळेवर लॉगिन करा.`, url: '/dashboard', key: `remind:${paper.id}:${user.id}` });
  const m = build({
    preheader: `${paper.title} · ${fmtIST(paper.starts_at)}`,
    heading: 'आज पेपर आहे! ⏰',
    bodyHtml: p(`नमस्कार ${h(user.name)},`) + p('तुमचा ऑनलाइन पेपर लवकरच सुरू होत आहे.')
      + box([['पेपर', h(paper.title)], ['वेळ', h(fmtIST(paper.starts_at))], ['कालावधी', `${paper.duration_min} मिनिटे`]])
      + p('मोबाईल चार्ज ठेवा, इंटरनेट तपासा आणि वेळेवर लॉगिन करा. पेपर सर्वांसाठी एकाच वेळी बंद होतो.'),
    cta: { label: 'परीक्षा पेज उघडा', url: `${SITE_URL}/dashboard` },
  });
  return queue({ to: user.email, subject: `आठवण: ${paper.title} · ${fmtIST(paper.starts_at, false)}`, key: `remind:${paper.id}:${user.id}`, ...m });
}

function resultReady(user, paper, attempt, rank, participants, monthly) {
  notify(user.id, { kind: 'award', title: `निकाल: ${paper.title}`, body: `तुम्हाला ${sc(attempt.score)} गुण मिळाले. पेपर रँक #${rank} / ${participants}.`, url: `/result/${paper.id}`, key: `result:${paper.id}:${user.id}` });
  const rows = [['गुण', `<span style="font-size:18px;color:#12105a">${sc(attempt.score)}</span>`], ['बरोबर / चूक', `${attempt.correct} / ${attempt.wrong}`], ['पेपर रँक', `#${rank} / ${participants}`]];
  if (monthly) rows.push(['मासिक एकूण', `${sc(monthly.total)} (रँक #${monthly.rank})`]);
  const m = build({
    preheader: `${paper.title}: तुम्हाला ${sc(attempt.score)} गुण मिळाले.`,
    heading: 'तुमचा निकाल आला आहे',
    bodyHtml: p(`नमस्कार ${h(user.name)},`) + p(`<b>${h(paper.title)}</b> चा निकाल:`) + box(rows)
      + p('उत्तरतालिका आणि स्पष्टीकरण वेबसाइटवर पहा.'),
    cta: { label: 'उत्तरतालिका पहा', url: `${SITE_URL}/result/${paper.id}` },
  });
  return queue({ to: user.email, subject: `निकाल: ${paper.title} · ${sc(attempt.score)} गुण`, key: `result:${paper.id}:${user.id}`, ...m });
}

function adminNewPayment(user, batch, utr) {
  const admins = q.all("SELECT email FROM users WHERE role = 'admin'");
  const m = build({
    heading: 'नवीन पेमेंट पडताळणीसाठी',
    bodyHtml: box([['विद्यार्थी', h(user.name)], ['ईमेल', h(user.email)], ['बॅच', h(batch.name)], ['UTR', h(utr)]]),
    cta: { label: 'Payments उघडा', url: `${SITE_URL}/admin/payments` },
  });
  for (const a of admins) queue({ to: a.email, subject: `नवीन पेमेंट: ${user.name} · ₹${batch.fee}`, key: `adminpay:${a.email}:${user.id}:${batch.id}:${utr}`, ...m });
}

function testEmail(to) {
  const m = build({
    heading: 'Test email ✅',
    bodyHtml: p('KBP Maharashtra ची ईमेल सेटिंग बरोबर काम करत आहे.') + p('Email sending from the KBP website is working.'),
    cta: { label: 'वेबसाइट उघडा', url: SITE_URL },
  });
  return queue({ to, subject: 'KBP test email', ...m });
}

// ---------------------------------------------------------------- scheduled emails

const REMIND_BEFORE = (Number(process.env.REMIND_HOURS_BEFORE) || 3) * 3600e3;

/** Runs every minute: paper reminders and result emails. Dedupe keys make it safe to run repeatedly. */
function runJobs(now = Date.now()) {
  // Reminders: papers starting within the next few hours.
  for (const paper of q.all('SELECT * FROM papers WHERE starts_at > ? AND starts_at <= ?', now, now + REMIND_BEFORE)) {
    const users = q.all(`SELECT u.* FROM enrollments e JOIN users u ON u.id = e.user_id
      WHERE e.batch_id = ? AND e.status = 'approved'`, paper.batch_id);
    for (const u of users) paperReminder(u, paper);
  }
  // Results: papers that ended in the last 24 hours. Wait a minute first, so late auto-submits are in and ranks are final.
  finalizeExpired(now);
  for (const paper of q.all('SELECT * FROM papers WHERE ends_at <= ? AND ends_at > ?', now - 60e3, now - 864e5)) {
    const attempts = q.all(`SELECT a.*, u.name, u.email FROM attempts a JOIN users u ON u.id = a.user_id
      WHERE a.paper_id = ? AND a.submitted_at IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM email_outbox o WHERE o.dedupe_key = 'result:' || a.paper_id || ':' || a.user_id)`, paper.id);
    if (!attempts.length) continue;
    const board = paperLeaderboard(paper.id);
    const monthly = batchLeaderboard(paper.batch_id, now).rows;
    for (const a of attempts) {
      const r = board.find(x => x.user_id === a.user_id);
      const mo = monthly.find(x => x.user_id === a.user_id);
      resultReady({ id: a.user_id, name: a.name, email: a.email }, paper, a, r?.rank ?? '–', board.length, mo);
    }
  }
}

function start() {
  const tick = () => { try { runJobs(); } catch (e) { console.error('[mail] jobs', e); } sendPending().catch(e => console.error('[mail]', e)); };
  setTimeout(tick, 3000);
  setInterval(tick, 30_000).unref();
  console.log(CONFIGURED ? `[mail] sending via ${VIA} as ${FROM}` : `[mail] email not set up: emails are saved to ${PREVIEW_DIR}`);
}

module.exports = {
  CONFIGURED, VIA, FROM, SITE_URL, PREVIEW_DIR, start, sendPending, verifyConnection,
  welcome, paymentReceived, paymentApproved, paymentRejected, passwordReset, adminNewPayment, testEmail,
};
