// Student inbox: messages shown on the website at /inbox. The same events also send an email (mailer.js).
const { db, q, tx } = require('./db');

const isNew = !q.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'notifications'");
db.exec(`
CREATE TABLE IF NOT EXISTS broadcasts (      -- messages written by an admin
  id INTEGER PRIMARY KEY,
  audience TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  sent_to INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  broadcast_id INTEGER REFERENCES broadcasts(id) ON DELETE CASCADE,
  dedupe_key TEXT UNIQUE,                    -- the same alert is never added twice
  kind TEXT NOT NULL,                        -- info | ok | bad | clock | award | message
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  url TEXT,
  created_at INTEGER NOT NULL,
  read_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, id);
`);

function notify(userId, { kind = 'info', title, body, url = null, key = null, at = Date.now(), broadcast = null }) {
  q.run('INSERT OR IGNORE INTO notifications(user_id, broadcast_id, dedupe_key, kind, title, body, url, created_at) VALUES(?,?,?,?,?,?,?,?)',
    userId, broadcast, key, kind, title, body, url, at);
}

const texts = {
  approved: batch => ({ kind: 'ok', title: 'प्रवेश निश्चित!', body: `तुमचे पेमेंट मंजूर झाले आहे. ${batch} मध्ये तुमचा प्रवेश निश्चित झाला.`, url: '/dashboard' }),
  rejected: (batch, note) => ({ kind: 'bad', title: 'पेमेंट पडताळता आले नाही', body: `${batch}: तुमचे पेमेंट पडताळता आले नाही${note ? `. कारण: ${note}` : ''}. कृपया पुन्हा प्रयत्न करा किंवा KBP शी संपर्क करा.`, url: '/pay' }),
};

// First start with the inbox: show payment decisions that were made before it existed.
if (isNew) tx(() => {
  for (const e of q.all("SELECT e.*, b.name AS batch FROM enrollments e JOIN batches b ON b.id = e.batch_id WHERE e.status IN ('approved', 'rejected')")) {
    notify(e.user_id, { ...texts[e.status](e.batch, e.admin_note), at: e.reviewed_at || e.created_at });
  }
});

const unread = userId => q.get('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL', userId).n;

/** The latest 100 messages; opening the inbox marks them read. */
function open(userId) {
  const rows = q.all('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 100', userId);
  q.run('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL', Date.now(), userId);
  return rows;
}

function broadcast({ userIds, audience, title, body }) {
  return tx(() => {
    const id = Number(q.run('INSERT INTO broadcasts(audience, title, body, sent_to, created_at) VALUES(?,?,?,?,?)', audience, title, body, userIds.length, Date.now()).lastInsertRowid);
    for (const u of userIds) notify(u, { kind: 'message', title, body, broadcast: id });
    return id;
  });
}

module.exports = { notify, texts, unread, open, broadcast };
