// npm run remove-demo: shows the demo data, asks, then deletes it. Same as the button in Admin > Batches.
const readline = require('readline');
const { findDemo, removeDemo } = require('../demo');

const d = findDemo();
if (!d.list.length) { console.log('No demo data found. Nothing to do.'); process.exit(0); }
if (!d.hasRealAdmin) {
  console.error('Stopped: the only admin account is the demo one. Create your own first:\n  npm run create-admin -- you@gmail.com "a-strong-password" "Your Name"');
  process.exit(1);
}
console.log('This will be deleted permanently:\n\n  ' + d.list.join('\n  '));
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
rl.question('\nType yes to delete the demo data: ', answer => {
  rl.close();
  if (answer.trim().toLowerCase() !== 'yes') { console.log('Nothing was deleted.'); return; }
  const r = removeDemo();
  console.log(`\nDone. Backup: ${r.file}`);
  if (r.upiRemoved) console.log('Now set your real UPI ID in Admin > Site content, or students cannot pay.');
});
