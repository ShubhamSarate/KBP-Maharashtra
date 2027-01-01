// Usage: node scripts/create-admin.js <email> <password> "<name>"
// Creates an admin account, or makes an existing account an admin and sets its password.
const { q, hashPassword } = require('../db');
const passwords = require('../public/password');

const [rawEmail, password, name = 'KBP Admin'] = process.argv.slice(2);
const email = String(rawEmail || '').trim().toLowerCase();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || !password) {
  console.error('Usage: node scripts/create-admin.js <email> <password (10+ characters)> "<name>"');
  process.exit(1);
}
const weak = passwords.problem(password, { email, name }, 10, 'en');
if (weak) { console.error(weak); process.exit(1); }
const existing = q.get('SELECT id FROM users WHERE email = ?', email);
if (existing) {
  q.run("UPDATE users SET role = 'admin', pass_hash = ? WHERE id = ?", hashPassword(password), existing.id);
  console.log(`${email} is now an admin.`);
} else {
  q.run("INSERT INTO users(name, email, pass_hash, role, created_at) VALUES(?, ?, ?, 'admin', ?)", name, email, hashPassword(password), Date.now());
  console.log(`Admin ${email} created.`);
}
