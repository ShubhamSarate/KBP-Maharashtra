// Usage:
//   node scripts/remove-user.js <email>          shows the account and what would be deleted
//   node scripts/remove-user.js <email> --yes    deletes it permanently
// Deleting an account also deletes its sessions, enrollments, exam attempts and password-reset links.
const { q, tx } = require('../db');

const email = String(process.argv[2] || '').trim().toLowerCase();
const confirm = process.argv.includes('--yes');
if (!email) { console.error('Usage: node scripts/remove-user.js <email> [--yes]'); process.exit(1); }

const u = q.get('SELECT id, name, email, role FROM users WHERE email = ?', email);
if (!u) { console.log(`No account with email ${email}.`); process.exit(0); }

const count = sql => q.get(sql, u.id).n;
const info = {
  enrollments: count('SELECT COUNT(*) AS n FROM enrollments WHERE user_id = ?'),
  attempts: count('SELECT COUNT(*) AS n FROM attempts WHERE user_id = ?'),
};
console.log(`Account: ${u.name} <${u.email}> (${u.role})`);
console.log(`Linked: ${info.enrollments} enrollment(s), ${info.attempts} exam attempt(s)`);

if (u.role === 'admin' && q.get("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").n === 1) {
  console.log('Note: this is the only admin. Create another admin first if you still need admin access.');
}
if (!confirm) { console.log('\nNothing deleted. Run again with --yes to delete this account permanently.'); process.exit(0); }

tx(() => {
  q.run('DELETE FROM sessions WHERE user_id = ?', u.id);
  q.run('DELETE FROM password_resets WHERE user_id = ?', u.id);
  q.run('DELETE FROM attempts WHERE user_id = ?', u.id);
  q.run('DELETE FROM enrollments WHERE user_id = ?', u.id);
  q.run('DELETE FROM users WHERE id = ?', u.id);
});
console.log(`Deleted ${u.email}.`);
