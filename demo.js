// Finds and removes the demo data that `npm run seed-demo` created. Real students and batches stay.
// Used by Admin > Batches ("Delete demo data") and by `npm run remove-demo`.
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { q, tx, DATA_DIR, PRIVATE_DIR, getSettings } = require('./db');

const DEMO_USER = "email LIKE '%@example.com'";
const isDemoUser = u => /@example\.com$/i.test(u?.email || '');

function findDemo() {
  const batches = q.all("SELECT * FROM batches WHERE name LIKE '%(Demo)%'");
  const users = q.all(`SELECT * FROM users WHERE ${DEMO_USER}`);
  const winners = q.all("SELECT * FROM winners WHERE name = 'Demo Winner'");
  const emails = q.get("SELECT COUNT(*) AS n FROM email_outbox WHERE to_email LIKE '%@example.com'").n;
  const s = getSettings();
  const settings = [['upi_id', 'kbpdemo@examplebank', 'demo UPI ID'], ['prize_amount', '₹2,000 रोख बक्षीस', 'demo prize amount']].filter(([k, v]) => s[k] === v);

  const list = [];
  for (const b of batches) {
    const n = sql => q.get(sql, b.id).n;
    list.push(`Batch "${b.name}" with ${n('SELECT COUNT(*) AS n FROM papers WHERE batch_id = ?')} papers and ${n('SELECT COUNT(*) AS n FROM questions WHERE paper_id IN (SELECT id FROM papers WHERE batch_id = ?)')} questions`);
    const real = n(`SELECT COUNT(*) AS n FROM enrollments e JOIN users u ON u.id = e.user_id WHERE e.batch_id = ? AND NOT (u.${DEMO_USER})`);
    if (real) list.push(`NOTE: ${real} real account(s) joined this demo batch. The accounts stay, but their payment and results in it are deleted`);
  }
  if (users.length) list.push(`${users.length} demo accounts (@example.com)`);
  if (winners.length) list.push(`${winners.length} demo winner`);
  if (emails) list.push(`${emails} saved emails to @example.com addresses`);
  for (const [, v, label] of settings) list.push(`The ${label}: ${v}`);
  return { batches, users, winners, settings, list, hasRealAdmin: !!q.get(`SELECT 1 FROM users WHERE role = 'admin' AND NOT (${DEMO_USER})`) };
}

/** Saves a copy of the whole database in data/ and returns its path. */
function backup(label) {
  const file = path.join(DATA_DIR, `backup-before-${label}-${Date.now()}.db`);
  const src = new DatabaseSync(path.join(DATA_DIR, 'kbp.db'));
  try { src.prepare('VACUUM INTO ?').run(file); } finally { src.close(); }
  return file;
}

// Papers, questions, attempts and enrollments go with the batch. Returns the payment screenshots to delete.
function dropBatch(id) {
  const shots = q.all('SELECT screenshot FROM enrollments WHERE batch_id = ?', id).map(e => e.screenshot);
  for (const p of q.all('SELECT id FROM papers WHERE batch_id = ?', id)) {
    q.run("DELETE FROM email_outbox WHERE status = 'pending' AND (dedupe_key LIKE ? OR dedupe_key LIKE ?)", `remind:${p.id}:%`, `result:${p.id}:%`);
  }
  q.run('DELETE FROM batches WHERE id = ?', id);
  return shots;
}
const dropShots = files => { for (const f of files) if (/^[a-f0-9]{24}\.(jpg|png|webp)$/.test(f || '')) fs.rmSync(path.join(PRIVATE_DIR, f), { force: true }); };

function deleteBatch(id) {
  const file = backup('batch-delete');
  dropShots(tx(() => dropBatch(id)));
  return file;
}

function removeDemo() {
  const d = findDemo();
  if (!d.hasRealAdmin) throw new Error('The only admin account is the demo one. Create your own admin first.');
  const file = backup('demo-removal');
  const shots = tx(() => {
    const out = d.batches.flatMap(b => dropBatch(b.id));
    for (const u of d.users) {
      out.push(...q.all('SELECT screenshot FROM enrollments WHERE user_id = ?', u.id).map(e => e.screenshot));
      q.run('DELETE FROM users WHERE id = ?', u.id);
    }
    for (const w of d.winners) q.run('DELETE FROM winners WHERE id = ?', w.id);
    q.run("DELETE FROM email_outbox WHERE to_email LIKE '%@example.com'");
    for (const [k] of d.settings) q.run('DELETE FROM settings WHERE key = ?', k);
    return out;
  });
  dropShots(shots);
  const previews = path.join(DATA_DIR, 'mail-preview');
  if (fs.existsSync(previews)) for (const f of fs.readdirSync(previews)) if (f.endsWith('@example.com.html')) fs.rmSync(path.join(previews, f));
  return { file, upiRemoved: d.settings.some(([k]) => k === 'upi_id') };
}

module.exports = { findDemo, removeDemo, deleteBatch, isDemoUser };
