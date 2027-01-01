// Fills an EMPTY database with synthetic demo data so you can click around.
// Demo logins (local testing only):
//   admin   admin@example.com / demo-admin-123
//   student student1@example.com / demo1234
// Papers: P1 ended yesterday (has results), P2 is LIVE now, P3 + P4 upcoming.
const { q, tx, hashPassword, finalizeAttempt, setSetting } = require('../db');

if (q.get('SELECT 1 FROM users LIMIT 1')) {
  console.error('Database is not empty. Delete the data/ folder first if you want a fresh demo.');
  process.exit(1);
}

const QUESTIONS = [
  ['महाराष्ट्राची राजधानी कोणती?', 'मुंबई', 'पुणे', 'नागपूर', 'नाशिक', 'A', 'मुंबई ही महाराष्ट्राची राजधानी आहे.'],
  ['भारताचे संविधान कोणत्या दिवशी लागू झाले?', '15 ऑगस्ट 1947', '26 जानेवारी 1950', '26 नोव्हेंबर 1949', '2 ऑक्टोबर 1950', 'B', null],
  ['25 × 4 = ?', '90', '100', '110', '120', 'B', null],
  ['महाराष्ट्र दिन कधी साजरा केला जातो?', '1 मे', '15 ऑगस्ट', '26 जानेवारी', '2 ऑक्टोबर', 'A', null],
  ['गोदावरी नदीचा उगम कोठे होतो?', 'त्र्यंबकेश्वर', 'महाबळेश्वर', 'भीमाशंकर', 'कोल्हापूर', 'A', null],
  ['12, 24, 48, ?', '64', '72', '96', '100', 'C', 'प्रत्येक संख्या दुप्पट होते.'],
  ['भारताचे पहिले पंतप्रधान कोण होते?', 'पंडित जवाहरलाल नेहरू', 'सरदार पटेल', 'डॉ. राजेंद्र प्रसाद', 'लाल बहादूर शास्त्री', 'A', null],
  ['Choose the synonym of "Brave"', 'Coward', 'Courageous', 'Weak', 'Lazy', 'B', null],
  ['200 चे 15% किती?', '25', '30', '35', '40', 'B', null],
  ['Which is the national animal of India?', 'Lion', 'Elephant', 'Tiger', 'Peacock', 'C', null],
];

const NAMES = ['Demo Student 1', 'Demo Student 2', 'Demo Student 3', 'Demo Student 4', 'Demo Student 5', 'Demo Student 6', 'Demo Student 7', 'Demo Student 8'];

const now = Date.now();
const MIN = 60e3, DAY = 864e5;

tx(() => {
  q.run("INSERT INTO users(name, email, pass_hash, role, created_at) VALUES('KBP Admin (demo)', 'admin@example.com', ?, 'admin', ?)", hashPassword('demo-admin-123'), now);
  const pw = hashPassword('demo1234');
  const userIds = NAMES.map((name, i) => Number(q.run('INSERT INTO users(name, email, mobile, pass_hash, created_at) VALUES(?, ?, ?, ?, ?)', name, `student${i + 1}@example.com`, `900000000${i + 1}`, pw, now).lastInsertRowid));

  const batchId = Number(q.run("INSERT INTO batches(name, fee, prize_note, created_at) VALUES('जानेवारी 2027 बॅच (Demo)', 200, 'मासिक ऑनलाइन टॉपरला बक्षीस', ?)", now).lastInsertRowid);
  const starts = [now - DAY, now - 5 * MIN, now + 6 * DAY, now + 13 * DAY];
  const paperIds = starts.map((s, i) => Number(q.run('INSERT INTO papers(batch_id, title, starts_at, duration_min, late_min, ends_at, created_at) VALUES(?, ?, ?, 90, 10, ?, ?)',
    batchId, `रविवार पेपर ${i + 1}`, s, s + 100 * MIN, now).lastInsertRowid));

  for (const pid of paperIds) QUESTIONS.forEach((x, i) => q.run('INSERT INTO questions(paper_id, position, text, opt_a, opt_b, opt_c, opt_d, correct, explanation) VALUES(?,?,?,?,?,?,?,?,?)', pid, i + 1, ...x));

  // Students 1-7 approved, student 8 pending payment
  userIds.forEach((uid, i) => q.run('INSERT INTO enrollments(user_id, batch_id, status, utr, created_at) VALUES(?, ?, ?, ?, ?)',
    uid, batchId, i < 7 ? 'approved' : 'pending', `DEMO00000${i + 1}`, now));

  // Paper 1 results for students 2-7 (student 1 is left to try it themselves)
  const qids = q.all('SELECT id, correct FROM questions WHERE paper_id = ? ORDER BY position', paperIds[0]);
  userIds.slice(1, 7).forEach((uid, k) => {
    const answers = {};
    qids.forEach((qq, j) => { if (j < 10 - k) answers[qq.id] = (j + k) % 4 === 0 && k > 0 ? 'D' : qq.correct; });
    const started = starts[0] + 2 * MIN;
    const r = q.run('INSERT INTO attempts(user_id, paper_id, started_at, deadline, answers) VALUES(?, ?, ?, ?, ?)', uid, paperIds[0], started, started + 90 * MIN, JSON.stringify(answers));
    finalizeAttempt(Number(r.lastInsertRowid), started + (40 + k * 5) * MIN);
  });
});

// Demo-only values so the QR and winners sections have something to show.
setSetting('upi_id', 'kbpdemo@examplebank');
setSetting('prize_amount', '₹2,000 रोख बक्षीस');
q.run("INSERT INTO winners(name, title, score, prize, position, created_at) VALUES('Demo Winner', 'डिसेंबर 2026 · ऑनलाइन टॉपर', '352 / 400', '₹2,000', 0, ?)", now);

console.log('Demo data created.\n  Admin:   admin@example.com / demo-admin-123\n  Student: student1@example.com / demo1234 (Paper 2 is live now)');
