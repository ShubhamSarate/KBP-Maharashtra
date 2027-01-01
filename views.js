// HTML templates (server-rendered). Every user- or admin-supplied value goes through h().
const { fmtIST, toISTInput } = require('./db');
const passwords = require('./public/password');

function h(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const nl2br = s => h(s).replace(/\n/g, '<br>');
const sc = n => (n == null ? '–' : Number.isInteger(n) ? String(n) : Number(n).toFixed(2));
function dur(ms) {
  if (ms == null) return '–';
  const s = Math.max(0, Math.round(ms / 1000));
  const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
  return hh ? `${hh} तास ${mm} मि` : `${mm} मि ${String(ss).padStart(2, '0')} से`;
}
const safeJson = obj => JSON.stringify(obj).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const waLink = n => `https://wa.me/${String(n).replace(/\D/g, '').replace(/^(\d{10})$/, '91$1')}`;

// ---------- icons (Feather-style, inline SVG) ----------
const ICONS = {
  check: '<polyline points="20 6 9 17 4 12"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  award: '<circle cx="12" cy="8" r="7"/><polyline points="8.21 13.89 7 23 12 20 17 23 15.79 13.88"/>',
  chart: '<line x1="12" y1="20" x2="12" y2="10"/><line x1="18" y1="20" x2="18" y2="4"/><line x1="6" y1="20" x2="6" y2="16"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  home: '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
  instagram: '<rect x="2" y="2" width="20" height="20" rx="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/>',
  chat: '<path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>',
  mail: '<path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
  arrow: '<line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>',
  phone: '<rect x="5" y="2" width="14" height="20" rx="2"/><line x1="12" y1="18" x2="12.01" y2="18"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  menu: '<line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/>',
  zap: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  gift: '<polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/>',
  edit: '<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>',
  eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
  grid: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  rupee: '<path d="M6 3h12M6 8h12M6 13l8.5 8M6 13h3a5 5 0 0 0 0-10"/>',
};
const icon = (n, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ''}</svg>`;

// ================================================================== layout

function layout({ title, user, body, flash, settings = {}, bare = false, active = '', unread = 0 }) {
  const dot = unread ? `<b class="count" aria-label="${unread} new">${unread > 9 ? '9+' : unread}</b>` : '';
  const s = settings;
  const isAdmin = user?.role === 'admin';
  const header = bare ? '' : `
<header class="site-header">
  <div class="hdr">
    <a class="brand" href="/">
      <img src="/static/logo-96.png" alt="KBP" width="44" height="44">
      <span class="brand-txt"><b>KBP Maharashtra</b><small>कोण बनणार पोलीस</small></span>
    </a>
    <nav class="nav-desk">
      <a href="/" class="${active === 'home' ? 'on' : ''}">मुख्यपृष्ठ</a>
      <a href="/leaderboard" class="${active === 'board' ? 'on' : ''}">लीडरबोर्ड</a>
      ${user ? `<a href="/dashboard" class="${active === 'dash' ? 'on' : ''}">माझ्या परीक्षा</a>` : ''}
      ${isAdmin ? `<a href="/admin" class="${active === 'admin' ? 'on' : ''}">Admin</a>` : ''}
    </nav>
    <div class="hdr-right">
      ${user
        ? `<a class="bell hide-phone${active === 'inbox' ? ' on' : ''}" href="/inbox" title="संदेश" aria-label="संदेश">${icon('bell')}${dot}</a><form method="post" action="/logout" class="inline"><button class="btn btn-outline btn-sm">${icon('logout')}<span class="hide-xs">लॉगआउट</span></button></form>`
        : `<a class="btn btn-outline btn-sm" href="/login">लॉगिन</a><a class="btn btn-gold btn-sm hide-xs" href="/register">मोफत नोंदणी</a>`}
    </div>
  </div>
</header>`;

  const tabbar = (!bare && user) ? `
<nav class="tabbar" aria-label="Main">
  <a href="/" class="${active === 'home' ? 'on' : ''}">${icon('home')}<span>मुख्य</span></a>
  <a href="/dashboard" class="${active === 'dash' ? 'on' : ''}">${icon('file')}<span>परीक्षा</span></a>
  <a href="/leaderboard" class="${active === 'board' ? 'on' : ''}">${icon('chart')}<span>लीडरबोर्ड</span></a>
  <a href="/inbox" class="${active === 'inbox' ? 'on' : ''}"><i class="tab-ic">${icon('bell')}${dot}</i><span>संदेश</span></a>
  ${isAdmin ? `<a href="/admin" class="${active === 'admin' ? 'on' : ''}">${icon('settings')}<span>Admin</span></a>` : ''}
</nav>` : '';

  const flashHtml = flash?.ok ? `<div class="flash ok">${icon('check')}<span>${h(flash.ok)}</span></div>`
    : flash?.err ? `<div class="flash err"><span>${h(flash.err)}</span></div>` : '';
  const announce = !bare && s.announcement ? `<div class="announce">${icon('zap')}<span>${h(s.announcement)}</span></div>` : '';

  const footer = bare ? '' : `
<footer class="site-footer">
  <div class="foot-grid">
    <div>
      <div class="brand foot-brand"><img src="/static/logo-96.png" alt="" width="40" height="40"><span class="brand-txt"><b>KBP Maharashtra</b><small>कोण बनणार पोलीस</small></span></div>
      <p>महाराष्ट्र पोलीस भरतीची तयारी करणाऱ्या विद्यार्थ्यांसाठी रविवारची सराव परीक्षा — ऑफलाइन आणि ऑनलाइन.</p>
      <div data-install hidden><button type="button" class="btn btn-glass btn-sm" data-install-btn>${icon('phone')} ॲप इन्स्टॉल करा</button></div>
    </div>
    <div>
      <h4>लिंक्स</h4>
      <a href="/leaderboard">लीडरबोर्ड</a>
      <a href="/terms">अटी व शर्ती</a>
      <a href="/refund">परतावा धोरण</a>
      <a href="/privacy">गोपनीयता धोरण</a>
    </div>
    <div>
      <h4>संपर्क</h4>
      ${s.instagram_url ? `<a href="${h(s.instagram_url)}" target="_blank" rel="noopener">${icon('instagram')} Instagram</a>` : ''}
      ${s.whatsapp_number ? `<a href="${h(waLink(s.whatsapp_number))}" target="_blank" rel="noopener">${icon('chat')} WhatsApp</a>` : ''}
      ${s.contact_email ? `<a href="mailto:${h(s.contact_email)}">${icon('mail')} ${h(s.contact_email)}</a>` : ''}
    </div>
  </div>
  <div class="foot-bottom">© ${new Date().getFullYear()} KBP Maharashtra. सर्व हक्क राखीव.</div>
</footer>`;

  return `<!DOCTYPE html>
<html lang="mr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#12105a">
<meta name="description" content="KBP Maharashtra ऑनलाइन परीक्षा — महाराष्ट्र पोलीस भरती रविवार सराव पेपर, मासिक लीडरबोर्ड आणि टॉपर बक्षीस.">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="KBP Exam">
<meta name="format-detection" content="telephone=no">
<meta property="og:title" content="KBP Maharashtra Online Exam">
<meta property="og:image" content="/static/icon-512.jpg">
<title>${h(title)} · KBP Maharashtra</title>
<link rel="icon" type="image/png" href="/static/logo-192.png">
<link rel="apple-touch-icon" href="/static/icon-512.png">
<link rel="manifest" href="/static/manifest.json">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Mukta:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/static/style.css?v=8">
</head>
<body class="${bare ? 'bare' : ''} ${user && !bare ? 'has-tabbar' : ''}">
${header}
${announce}
<main class="wrap">
${flashHtml}
${body}
</main>
${footer}
${tabbar}
<script src="/static/app.js?v=4" defer></script>
</body>
</html>`;
}

// ================================================================== public

function faqItems(text) {
  const items = [];
  let cur = null;
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = line.match(/^\s*(Q|A)\s*:\s*(.*)$/i);
    if (m && m[1].toUpperCase() === 'Q') { cur = { q: m[2], a: '' }; items.push(cur); }
    else if (m && cur) cur.a += (cur.a ? '\n' : '') + m[2];
    else if (cur && line.trim()) cur.a += '\n' + line.trim();
  }
  return items.filter(i => i.q && i.a);
}

function home({ batch, papers, board, user, settings: s, winners, nextPaper, stats }) {
  const top = board ? board.rows.slice(0, 10) : [];
  const fee = batch?.fee ?? 200;
  const faqs = faqItems(s.faq);
  return `
<section class="hero">
  <div class="hero-in">
    <div class="hero-logo-wrap"><img class="hero-logo" src="/static/logo.png" alt="कोण बनणार पोलीस" width="240" height="240"></div>
    <div class="hero-copy">
      ${s.hero_badge ? `<span class="badge-live"><i></i>${h(s.hero_badge)}</span>` : ''}
      <h1>${h(s.hero_title)}</h1>
      <p class="lead">${h(s.hero_text)}</p>
      <div class="price-card">
        <span class="price-label">मासिक बॅच फी</span>
        <div><span class="amt">₹${h(fee)}</span><span class="per">/ संपूर्ण महिना</span></div>
        <ul>
          <li>${icon('check')} सलग 4 रविवार, 4 पेपर</li>
          <li>${icon('check')} गुण, उत्तरतालिका व रँक</li>
          <li>${icon('check')} मासिक टॉपरला बक्षीस</li>
        </ul>
      </div>
      <div class="cta">
        ${user
          ? `<a class="btn btn-gold btn-lg" href="/dashboard">माझ्या परीक्षा ${icon('arrow')}</a>`
          : `<a class="btn btn-gold btn-lg" href="/register">मोफत खाते तयार करा ${icon('arrow')}</a><a class="btn btn-glass btn-lg" href="/login">लॉगिन</a>`}
      </div>
      ${user ? '' : `<p class="free-note">${icon('check')} <span>खाते आणि लॉगिन <b>मोफत</b>. ₹${h(fee)} फक्त बॅचमध्ये प्रवेश घेताना.</span></p>`}
      <div class="trust">
        <span>${icon('lock')} सुरक्षित UPI पेमेंट</span>
        <span>${icon('phone')} Android व iPhone</span>
        <span>${icon('zap')} त्वरित निकाल</span>
      </div>
    </div>
  </div>
</section>

${nextPaper ? `
<section class="next-paper card">
  <div class="np-ic">${icon('calendar')}</div>
  <div class="np-body">
    <span class="kicker">पुढील पेपर</span>
    <h3>${h(nextPaper.title)}</h3>
    <p>${h(fmtIST(nextPaper.starts_at))} · ${nextPaper.duration_min} मिनिटे</p>
  </div>
  <div class="np-count"><span>सुरू होण्यास</span><b data-countdown="${nextPaper.starts_at}"></b></div>
</section>` : ''}

<section class="stats">
  <div><b>4</b><span>रविवार / महिना</span></div>
  <div><b>1</b><span>मासिक टॉपर</span></div>
  <div><b>₹${h(fee)}</b><span>संपूर्ण महिना</span></div>
  ${stats.students >= 50 ? `<div><b>${stats.students}+</b><span>विद्यार्थी</span></div>` : `<div><b>${icon('zap')}</b><span>त्वरित निकाल</span></div>`}
</section>

<section class="sec prize">
  <div class="prize-in">
    <div class="prize-ic">${icon('award')}</div>
    <div>
      <span class="kicker gold">बक्षीस</span>
      <h2>${h(s.prize_title)}</h2>
      ${s.prize_amount ? `<div class="prize-amt">${h(s.prize_amount)}</div>` : ''}
      <p>${nl2br(s.prize_text)}</p>
      ${s.offline_note ? `<p class="prize-note">${nl2br(s.offline_note)}</p>` : ''}
    </div>
  </div>
</section>

<section class="sec">
  <div class="sec-head"><span class="kicker">प्रक्रिया</span><h2>ऑनलाइन परीक्षा कशी द्यायची?</h2></div>
  <ol class="steps4">
    <li><span class="n">1</span><div><h3>मोफत नोंदणी करा</h3><p>तुमच्या ईमेल आयडीने खाते तयार करा. यासाठी पैसे लागत नाहीत.</p></div></li>
    <li><span class="n">2</span><div><h3>बॅचमध्ये प्रवेश घ्या</h3><p>लॉगिन केल्यावर ₹${h(fee)} भरा: UPI QR स्कॅन करून पेमेंट करा आणि UTR नंबर व स्क्रीनशॉट पाठवा.</p></div></li>
    <li><span class="n">3</span><div><h3>रविवारी पेपर द्या</h3><p>ऑफलाइन परीक्षेच्या वेळीच, तुमच्या मोबाईलवरून.</p></div></li>
    <li><span class="n">4</span><div><h3>निकाल व रँक</h3><p>पेपर संपताच गुण, उत्तरतालिका आणि लीडरबोर्ड.</p></div></li>
  </ol>
</section>

<section class="sec card topper">
  <div class="sec-head"><span class="kicker">मासिक टॉपर</span><h2>मासिक टॉपर कसा ठरतो?</h2></div>
  <p>महिन्यातील चारही रविवारच्या पेपरचे गुण एकत्र केले जातात. सर्वाधिक एकूण गुण मिळवणारा <b>एक विद्यार्थी</b> महिन्याचा ऑनलाइन टॉपर ठरतो.</p>
  <div class="sum">
    <div><small>पेपर 1</small><b>88</b></div><i>+</i>
    <div><small>पेपर 2</small><b>85</b></div><i>+</i>
    <div><small>पेपर 3</small><b>90</b></div><i>+</i>
    <div><small>पेपर 4</small><b>83</b></div><i>=</i>
    <div class="tot"><small>एकूण</small><b>346</b></div>
  </div>
  <p class="muted small">एकूण गुण समान असल्यास, चारही पेपर कमी एकूण वेळेत पूर्ण करणाऱ्या विद्यार्थ्याला वरचा क्रमांक मिळतो. चुकलेल्या पेपरचे गुण 0 धरले जातात.</p>
</section>

${batch && papers.length ? `
<section class="sec card">
  <div class="sec-head"><span class="kicker">वेळापत्रक</span><h2>${h(batch.name)}</h2></div>
  <ul class="sched">
  ${papers.map((p, i) => `<li><span class="sn">${i + 1}</span><div><b>${h(p.title)}</b><small>${h(fmtIST(p.starts_at))} · ${p.duration_min} मिनिटे</small></div></li>`).join('')}
  </ul>
</section>` : ''}

${winners.length ? `
<section class="sec">
  <div class="sec-head"><span class="kicker gold">विजेते</span><h2>आमचे विजेते</h2></div>
  <div class="winners">
  ${winners.map(w => `<figure class="winner">
    <div class="w-photo">${w.photo ? `<img src="/uploads/${h(w.photo)}" alt="${h(w.name)}" loading="lazy">` : icon('user')}</div>
    <figcaption>
      <b>${h(w.name)}</b>
      ${w.title ? `<span>${h(w.title)}</span>` : ''}
      <div class="w-meta">${w.score ? `<em>${h(w.score)} गुण</em>` : ''}${w.prize ? `<em class="gold">${h(w.prize)}</em>` : ''}</div>
    </figcaption>
  </figure>`).join('')}
  </div>
</section>` : ''}

${top.length ? `
<section class="sec card">
  <div class="sec-head row-between"><div><span class="kicker">लीडरबोर्ड</span><h2>टॉप 10 · ${h(batch.name)}</h2></div><a class="link-more" href="/leaderboard?batch=${batch.id}">संपूर्ण यादी ${icon('arrow')}</a></div>
  ${boardTable(board.ended, top, user?.id)}
</section>` : ''}

${faqs.length ? `
<section class="sec">
  <div class="sec-head"><span class="kicker">मदत</span><h2>नेहमी विचारले जाणारे प्रश्न</h2></div>
  <div class="faq">${faqs.map(f => `<details><summary>${h(f.q)}</summary><p>${nl2br(f.a)}</p></details>`).join('')}</div>
</section>` : ''}

${(s.instagram_url || s.whatsapp_number || s.contact_email) ? `
<section class="sec card contact">
  <div class="sec-head"><span class="kicker">संपर्क</span><h2>काही शंका आहे?</h2></div>
  <div class="contact-btns">
    ${s.whatsapp_number ? `<a class="btn btn-wa" href="${h(waLink(s.whatsapp_number))}" target="_blank" rel="noopener">${icon('chat')} WhatsApp करा</a>` : ''}
    ${s.instagram_url ? `<a class="btn btn-outline" href="${h(s.instagram_url)}" target="_blank" rel="noopener">${icon('instagram')} Instagram</a>` : ''}
    ${s.contact_email ? `<a class="btn btn-outline" href="mailto:${h(s.contact_email)}">${icon('mail')} ईमेल</a>` : ''}
  </div>
</section>` : ''}

${!user ? `<div class="sticky-cta"><div><b class="free">खाते मोफत</b><span>फी फक्त बॅच प्रवेशासाठी</span></div><a class="btn btn-gold" href="/register">नोंदणी करा</a></div>` : ''}`;
}

const pwToggle = `<button type="button" class="pw-toggle" aria-label="पासवर्ड दाखवा">${icon('eye')}</button>`;
// "New password" + "type it again" with the live checklist (public/password.js has the rules).
function newPassword({ label = 'पासवर्ड', user }) {
  const min = user?.role === 'admin' ? 10 : 8;
  return `<label>${label}
        <span class="pw"><input name="password" type="password" required minlength="${min}" maxlength="100" autocomplete="new-password" aria-describedby="pw-rules">${pwToggle}</span>
      </label>
      <div class="pw-rules" id="pw-rules" data-password-rules data-min="${min}"${user ? ` data-name="${h(user.name)}" data-email="${h(user.email)}" data-mobile="${h(user.mobile || '')}"` : ''}>
        <div class="pw-line"><span class="pw-bar"><i></i><i></i><i></i></span><b class="pw-word" aria-live="polite"></b></div>
        <ul>${passwords.check('', {}, min).map(x => `<li data-rule="${x.id}">${x.mr}</li>`).join('')}</ul>
      </div>
      <label>पासवर्ड पुन्हा लिहा
        <span class="pw"><input name="password2" type="password" required maxlength="100" autocomplete="new-password">${pwToggle}</span>
        <small class="pw-match" aria-live="polite"></small>
      </label>
      <script src="/static/password.js" defer></script><script src="/static/password-form.js" defer></script>`;
}

function authForm({ mode, values = {}, error, next = '' }) {
  const reg = mode === 'register';
  const safeNext = next.startsWith('/') && !next.startsWith('//') ? next : '';
  const qs = safeNext ? '?next=' + encodeURIComponent(safeNext) : '';
  return `
<section class="auth">
  <div class="auth-card card">
    <img src="/static/logo-192.png" alt="" class="auth-logo" width="88" height="88">
    <h1>${reg ? 'मोफत खाते तयार करा' : 'लॉगिन करा'}</h1>
    <p class="muted center">${reg ? 'KBP ऑनलाइन परीक्षा' : next.startsWith('/leaderboard') ? 'लीडरबोर्ड पाहण्यासाठी लॉगिन करा' : 'तुमच्या ईमेल आयडीने लॉगिन करा'}</p>
    ${reg ? `<div class="free-box">${icon('check')}<span><b>नोंदणीसाठी पैसे लागत नाहीत.</b><br>आधी खाते तयार करा. नंतर बॅचमध्ये प्रवेश घ्यायचा असेल तेव्हाच फी भरा.</span></div>` : ''}
    ${error ? `<div class="flash err"><span>${h(error)}</span></div>` : ''}
    <form method="post" action="/${reg ? 'register' : 'login'}${qs}" class="form">
      ${reg ? `<label>पूर्ण नाव<input name="name" required maxlength="80" autocomplete="name" value="${h(values.name)}" placeholder="उदा. राहुल पाटील"></label>` : ''}
      <label>ईमेल आयडी<input name="email" type="email" required maxlength="120" autocomplete="email" inputmode="email" autocapitalize="none" spellcheck="false" value="${h(values.email)}" placeholder="name@example.com"></label>
      ${reg ? `<label>मोबाईल नंबर (WhatsApp)<input name="mobile" type="tel" required inputmode="numeric" autocomplete="tel-national" pattern="[6-9][0-9]{9}" maxlength="10" placeholder="10 अंकी मोबाईल नंबर" value="${h(values.mobile)}"></label>` : ''}
      ${reg ? newPassword({}) : `<label>पासवर्ड
        <span class="pw"><input name="password" type="password" required maxlength="100" autocomplete="current-password">${pwToggle}</span>
      </label>`}
      <button class="btn btn-gold btn-block btn-lg">${reg ? 'मोफत खाते तयार करा' : 'लॉगिन'}</button>
    </form>
    <p class="muted center small">${reg
      ? `आधीच खाते आहे? <a href="/login${qs}">लॉगिन करा</a><br>नोंदणी करून तुम्ही <a href="/terms">अटी व शर्ती</a> आणि <a href="/privacy">गोपनीयता धोरण</a> मान्य करता.`
      : `<a href="/forgot">पासवर्ड विसरलात?</a><br>नवीन विद्यार्थी? <a href="/register${qs}">मोफत नोंदणी करा</a><br>लॉगिनसाठी फी लागत नाही.`}</p>
  </div>
</section>`;
}

// ================================================================== student

function paperStatus(p, attempt, now) {
  if (attempt?.submitted_at) return now >= p.ends_at ? 'result' : 'submitted';
  if (now < p.starts_at) return 'upcoming';
  if (now < p.ends_at) return attempt ? 'resume' : 'live';
  return 'missed';
}

function paperCard(p, a, now, i) {
  const st = paperStatus(p, a, now);
  const action = {
    upcoming: `<span class="chip">${icon('clock')} सुरू होण्यास <b data-countdown="${p.starts_at}"></b></span>`,
    live: `<a class="btn btn-gold btn-block" href="/exam/${p.id}">परीक्षा सुरू करा ${icon('arrow')}</a>`,
    resume: `<a class="btn btn-gold btn-block" href="/exam/${p.id}">परीक्षा पुढे सुरू करा ${icon('arrow')}</a>`,
    submitted: `<span class="chip ok">${icon('check')} सबमिट झाले · निकाल ${h(fmtIST(p.ends_at, false))} ला</span>`,
    result: `<a class="btn btn-outline btn-block" href="/result/${p.id}">गुण: <b>${sc(a?.score)}</b> · उत्तरे पहा</a>`,
    missed: `<span class="chip muted">चुकले (0 गुण)</span>`,
  }[st];
  return `<div class="paper ${st}">
    <div class="p-num">${i + 1}</div>
    <div class="p-info">
      <h3>${h(p.title)} ${st === 'live' || st === 'resume' ? '<span class="live-tag"><i></i>LIVE</span>' : ''}</h3>
      <p>${icon('calendar')} ${h(fmtIST(p.starts_at))}</p>
      <p>${icon('clock')} ${p.duration_min} मिनिटे · ${p.qcount} प्रश्न</p>
    </div>
    <div class="p-act">${action}</div>
  </div>`;
}

function dashboard({ user, batch, enrollment, papers, attempts, history, now }) {
  let batchHtml = '';
  if (!batch) {
    batchHtml = `<div class="card empty">${icon('calendar', 'big')}<h2>सध्या कोणतीही बॅच सुरू नाही</h2><p class="muted">पुढील मासिक बॅच लवकरच सुरू होईल. अपडेटसाठी KBP ला Instagram वर फॉलो करा.</p></div>`;
  } else if (!enrollment || enrollment.status === 'rejected') {
    batchHtml = `
    <div class="card join-card">
      ${enrollment?.status === 'rejected' ? `<div class="flash err"><span>तुमचे मागील पेमेंट पडताळता आले नाही${enrollment.admin_note ? ': ' + h(enrollment.admin_note) : ''}. कृपया पुन्हा प्रयत्न करा किंवा KBP शी संपर्क करा.</span></div>` : ''}
      <span class="kicker">प्रवेश घ्या</span>
      <h2>${h(batch.name)}</h2>
      <div class="join-price"><span class="amt">₹${batch.fee}</span><span>संपूर्ण महिना · 4 रविवार पेपर</span></div>
      ${batch.prize_note ? `<p class="prize-line">${icon('award')} ${h(batch.prize_note)}</p>` : ''}
      <a class="btn btn-gold btn-block btn-lg" href="/pay">₹${batch.fee} भरून प्रवेश घ्या ${icon('arrow')}</a>
    </div>`;
  } else if (enrollment.status === 'pending') {
    batchHtml = `
    <div class="card">
      <span class="kicker">${h(batch.name)}</span>
      <h2>पेमेंट पडताळणी सुरू आहे</h2>
      <ol class="timeline">
        <li class="done"><i>${icon('check')}</i><div><b>नोंदणी</b><small>पूर्ण</small></div></li>
        <li class="done"><i>${icon('check')}</i><div><b>पेमेंट तपशील पाठवले</b><small>UTR: <span class="mono">${h(enrollment.utr)}</span></small></div></li>
        <li class="cur"><i>${icon('clock')}</i><div><b>KBP पडताळणी</b><small>सहसा काही तासांत. पेज नंतर रिफ्रेश करा.</small></div></li>
        <li><i>4</i><div><b>बॅच सुरू</b><small>रविवारचे पेपर येथे दिसतील</small></div></li>
      </ol>
    </div>`;
  } else {
    batchHtml = `
    <div class="card">
      <div class="row-between"><div><span class="kicker ok">${icon('check')} प्रवेश निश्चित</span><h2>${h(batch.name)}</h2></div>
      <a class="btn btn-outline btn-sm" href="/leaderboard?batch=${batch.id}">${icon('chart')} लीडरबोर्ड</a></div>
      ${papers.length ? `<div class="papers">${papers.map((p, i) => paperCard(p, attempts[p.id], now, i)).join('')}</div>` : `<p class="muted">पेपर लवकरच जाहीर होतील.</p>`}
    </div>`;
  }

  const hist = history.length ? `
  <div class="card"><h2>मागील बॅच</h2><ul class="hist">
  ${history.map(b => `<li><a href="/leaderboard?batch=${b.id}">${h(b.name)}</a><span>एकूण <b>${sc(b.total)}</b>${b.rank ? ` · रँक #${b.rank}` : ''}</span></li>`).join('')}
  </ul></div>` : '';

  return `
<div class="greet">
  <div class="avatar">${h((user.name || '?').trim().charAt(0).toUpperCase())}</div>
  <div><span class="muted small">नमस्कार,</span><h1>${h(user.name)}</h1></div>
</div>
${batchHtml}${hist}
<div class="card install-card" data-install hidden><img src="/static/logo-96.png" alt="" width="44" height="44"><div><b>KBP ॲप इन्स्टॉल करा</b><small>होम स्क्रीनवरील आयकॉनवरून थेट उघडा</small></div><button type="button" class="btn btn-gold btn-sm" data-install-btn>इन्स्टॉल</button></div>`;
}

function payPage({ batch, settings: s, upiLink, enrollment }) {
  const qrSrc = s.qr_image ? (s.qr_data ? `/pay/custom-qr.svg?v=${h(s.qr_image)}` : `/uploads/${h(s.qr_image)}`) : (s.upi_id ? `/pay/qr.svg?b=${batch.id}` : '');
  return `
<p class="back"><a href="/dashboard">← माझ्या परीक्षा</a></p>
<h1 class="page-title">पेमेंट करा</h1>
<div class="pay-grid">
  <div class="card pay-card">
    <div class="pay-head">
      <div><span class="kicker">${h(batch.name)}</span><div class="pay-amt">₹${batch.fee}</div></div>
      <span class="chip">${icon('lock')} UPI</span>
    </div>
    ${qrSrc ? `
    <div class="qr-box">
      <img src="${qrSrc}" alt="UPI QR code" width="220" height="220">
      <p>कोणत्याही UPI ॲपने QR स्कॅन करा</p>
      <div class="upi-apps"><span>GPay</span><span>PhonePe</span><span>Paytm</span><span>BHIM</span></div>
    </div>` : '<div class="flash err"><span>UPI तपशील लवकरच उपलब्ध होतील. कृपया KBP शी संपर्क करा.</span></div>'}
    ${s.upi_id ? `
    <div class="upi-row">
      <div><small>UPI ID</small><b class="mono">${h(s.upi_id)}</b>${s.payee_name ? `<small>${h(s.payee_name)}</small>` : ''}</div>
      <button type="button" class="btn btn-outline btn-sm" data-copy="${h(s.upi_id)}">${icon('copy')} कॉपी</button>
    </div>
    <a class="btn btn-gold btn-block btn-lg only-mobile" href="${h(upiLink)}">${icon('phone')} UPI ॲपने ₹${batch.fee} भरा</a>
    <p class="small muted center only-mobile">बटणाने ॲप उघडले नाही तर (विशेषतः iPhone वर) UPI ID कॉपी करून GPay / PhonePe / Paytm मध्ये पेमेंट करा.</p>` : ''}
  </div>

  <div class="card">
    <h2>पेमेंट केल्यानंतर</h2>
    <p class="muted small">UPI ॲपमधील <b>UTR / Transaction ID</b> (12 अंकी) खाली टाका आणि पेमेंटचा स्क्रीनशॉट जोडा.</p>
    <form method="post" action="/enroll" enctype="multipart/form-data" class="form">
      <input type="hidden" name="batch_id" value="${batch.id}">
      <label>UTR / Transaction ID<input name="utr" required minlength="6" maxlength="40" autocomplete="off" autocapitalize="characters" placeholder="उदा. 412345678901" value="${h(enrollment?.status === 'rejected' ? '' : '')}"></label>
      <label class="file-drop">
        ${icon('upload')}
        <span class="fd-txt"><b>पेमेंट स्क्रीनशॉट जोडा</b><small>JPG / PNG, जास्तीत जास्त 5 MB</small></span>
        <input type="file" name="screenshot" accept="image/jpeg,image/png,image/webp" required>
      </label>
      <button class="btn btn-gold btn-block btn-lg">पेमेंट तपशील पाठवा</button>
    </form>
    <p class="small muted">${icon('shield')} तुमचा स्क्रीनशॉट फक्त KBP admin ला पडताळणीसाठी दिसतो.</p>
  </div>
</div>`;
}

function examStart({ paper, qcount, deadline, now }) {
  const mins = Math.floor((deadline - now) / 60000);
  return `
<section class="card narrow">
  <span class="kicker">तयार आहात?</span>
  <h1>${h(paper.title)}</h1>
  <div class="facts">
    <div><b>${qcount}</b><span>प्रश्न</span></div>
    <div><b>${mins}</b><span>मिनिटे</span></div>
    <div><b>${sc(paper.marks_per_q)}</b><span>गुण / प्रश्न</span></div>
    <div><b>${paper.negative ? '−' + sc(paper.negative) : '0'}</b><span>निगेटिव्ह</span></div>
  </div>
  ${mins < paper.duration_min ? '<div class="flash err"><span>तुम्ही उशिरा सुरू करत आहात. पेपर सर्वांसाठी एकाच वेळी बंद होईल.</span></div>' : ''}
  ${paper.instructions ? `<div class="note">${nl2br(paper.instructions)}</div>` : ''}
  <ul class="rules">
    <li>${icon('check')} तुमची उत्तरे आपोआप सेव्ह होतात. इंटरनेट गेले तरी परीक्षा सुरू ठेवा.</li>
    <li>${icon('clock')} टायमर सर्व्हरवर चालतो. पेज बंद केले तरी वेळ थांबत नाही. वेळ संपल्यावर पेपर आपोआप सबमिट होतो.</li>
    <li>${icon('eye')} दुसरे ॲप किंवा टॅब उघडल्यास त्याची नोंद होते.</li>
  </ul>
  <form method="post" action="/exam/${paper.id}/start"><button class="btn btn-gold btn-block btn-lg">परीक्षा सुरू करा ${icon('arrow')}</button></form>
</section>`;
}

function examRoom({ paper, attempt, questions, answers, now }) {
  const data = {
    attemptId: attempt.id, paperId: paper.id, deadline: attempt.deadline, serverNow: now,
    tabSwitches: attempt.tab_switches, answers,
    questions: questions.map(x => ({ id: x.id, text: x.text, o: [x.opt_a, x.opt_b, x.opt_c, x.opt_d] })),
  };
  return `
<div class="exam">
  <header class="exam-top">
    <img src="/static/logo-96.png" alt="">
    <div class="exam-title">${h(paper.title)}</div>
    <div class="save-state" id="saveState">Saved</div>
    <a href="#palette" class="jump" id="jumpBtn">${icon('grid')} <span id="jumpCount"></span></a>
    <div class="timer" id="timer">--:--</div>
  </header>
  <div class="exam-body">
    <section class="qpane">
      <div class="qhead"><span id="qnum"></span><button type="button" class="btn btn-outline btn-sm" id="markBtn">☆ Review</button></div>
      <div class="qtext" id="qtext"></div>
      <div class="opts" id="opts"></div>
      <div class="qnav">
        <button type="button" class="btn btn-outline" id="prevBtn">← मागे</button>
        <button type="button" class="btn btn-outline" id="clearBtn">पुसा</button>
        <button type="button" class="btn btn-gold" id="nextBtn">सेव्ह व पुढे →</button>
      </div>
    </section>
    <aside class="palette" id="palette">
      <div class="legend"><span class="dot ans"></span>उत्तर दिले <span class="dot mark"></span>Review <span class="dot"></span>बाकी</div>
      <div class="pgrid" id="pgrid"></div>
      <div class="counts" id="counts"></div>
      <button type="button" class="btn btn-red btn-block" id="submitBtn">पेपर सबमिट करा</button>
    </aside>
  </div>
</div>
<div class="modal" id="confirmModal" hidden>
  <div class="modal-box">
    <h3>पेपर सबमिट करायचा?</h3>
    <p id="confirmText"></p>
    <div class="row-end"><button type="button" class="btn btn-outline" id="cancelSubmit">मागे जा</button><button type="button" class="btn btn-red" id="doSubmit">हो, सबमिट करा</button></div>
  </div>
</div>
<script type="application/json" id="exam-data">${safeJson(data)}</script>
<script src="/static/exam.js?v=3" defer></script>`;
}

function resultPending({ paper }) {
  return `<section class="card narrow center">
    <div class="ok-circle">${icon('check')}</div>
    <h1>पेपर सबमिट झाला</h1>
    <p>${h(paper.title)}</p>
    <p class="lead">गुण आणि उत्तरतालिका पेपरची वेळ सर्वांसाठी संपल्यानंतर दिसतील:<br><b>${h(fmtIST(paper.ends_at))}</b></p>
    <a class="btn btn-gold" href="/dashboard">माझ्या परीक्षा</a>
  </section>`;
}

function result({ paper, attempt, questions, answers, rank, participants }) {
  const L = ['A', 'B', 'C', 'D'];
  const max = questions.length * paper.marks_per_q;
  const pct = max ? Math.max(0, Math.min(100, (attempt.score / max) * 100)) : 0;
  return `
<p class="back"><a href="/dashboard">← माझ्या परीक्षा</a></p>
<section class="card score-card">
  <span class="kicker">${h(paper.title)}</span>
  <div class="score-row">
    <div class="ring" style="--p:${pct.toFixed(1)}"><div><b>${sc(attempt.score)}</b><small>/ ${sc(max)}</small></div></div>
    <div class="score-stats">
      <div class="st ok"><b>${attempt.correct}</b><span>बरोबर</span></div>
      <div class="st bad"><b>${attempt.wrong}</b><span>चूक</span></div>
      <div class="st"><b>${attempt.unattempted}</b><span>सोडले</span></div>
      <div class="st gold"><b>#${rank}</b><span>${participants} पैकी रँक</span></div>
    </div>
  </div>
  <p class="muted small">${icon('clock')} लागलेला वेळ: ${dur(attempt.submitted_at - attempt.started_at)}</p>
  <div class="row-end"><a class="btn btn-outline btn-sm" href="/leaderboard/paper/${paper.id}">पेपर लीडरबोर्ड</a><a class="btn btn-outline btn-sm" href="/leaderboard?batch=${paper.batch_id}">मासिक लीडरबोर्ड</a></div>
</section>
<section class="card">
  <h2>उत्तरतालिका</h2>
  <ol class="review">
  ${questions.map(qq => {
    const mine = answers[qq.id];
    const status = !mine ? 'skip' : mine === qq.correct ? 'right' : 'wrong';
    const opts = [qq.opt_a, qq.opt_b, qq.opt_c, qq.opt_d];
    return `<li class="rq ${status}">
      <div class="rq-text">${nl2br(qq.text)}</div>
      <ul class="rq-opts">${opts.map((o, i) => {
        const l = L[i];
        const cls = l === qq.correct ? 'correct' : l === mine ? 'chosen' : '';
        return `<li class="${cls}"><b>${l}.</b> ${h(o)}${l === mine ? ' <em>(तुमचे उत्तर)</em>' : ''}</li>`;
      }).join('')}</ul>
      ${qq.explanation ? `<div class="expl"><b>स्पष्टीकरण:</b> ${h(qq.explanation)}</div>` : ''}
    </li>`;
  }).join('')}
  </ol>
</section>`;
}

function medal(rank) {
  return rank <= 3 ? `<span class="medal m${rank}">${rank}</span>` : rank;
}

function boardTable(papers, rows, meId) {
  if (!rows.length) return `<p class="muted">अजून निकाल नाहीत. प्रत्येक रविवारचा पेपर संपल्यानंतर लीडरबोर्ड अपडेट होतो.</p>`;
  return `<div class="tbl-wrap"><table class="tbl board">
  <thead><tr><th>#</th><th>नाव</th>${papers.map((p, i) => `<th title="${h(p.title)}">P${i + 1}</th>`).join('')}<th>एकूण</th><th class="hide-sm">वेळ</th></tr></thead>
  <tbody>${rows.map(r => `<tr class="${r.user_id === meId ? 'me' : ''}">
    <td>${medal(r.rank)}</td><td class="nm">${h(r.name)}</td>
    ${papers.map(p => `<td>${r.scores[p.id] == null ? '<span class="muted">0</span>' : sc(r.scores[p.id])}</td>`).join('')}
    <td><b>${sc(r.total)}</b></td><td class="hide-sm muted">${dur(r.time)}</td></tr>`).join('')}
  </tbody></table></div>`;
}

function leaderboard({ batches, batch, board, user }) {
  const pending = board ? board.papers.length - board.ended.length : 0;
  const me = user && board ? board.rows.find(r => r.user_id === user.id) : null;
  return `
<div class="page-head">
  <div><span class="kicker">${icon('award')} मासिक रँकिंग</span><h1 class="page-title">लीडरबोर्ड</h1></div>
  ${batches.length > 1 ? `<details class="menu"><summary>${icon('calendar')}<span>${h(batch?.name || '')}</span><i class="chev"></i></summary>
    <div class="menu-list">${batches.map(b => `<a href="/leaderboard?batch=${b.id}"${batch && b.id === batch.id ? ' class="on" aria-current="true"' : ''}>${h(b.name)}${batch && b.id === batch.id ? icon('check') : ''}</a>`).join('')}</div>
  </details>` : ''}
</div>
${!batch ? '<div class="card"><p class="muted">अजून कोणतीही बॅच नाही.</p></div>' : `
${me ? `<div class="you-card"><div><small>तुमची रँक</small><b>#${me.rank}</b></div><div><small>एकूण गुण</small><b>${sc(me.total)}</b></div><div><small>विद्यार्थी</small><b>${board.rows.length}</b></div></div>` : ''}
<div class="card">
  <div class="row-between"><h2>${h(batch.name)}</h2>
  <span class="chip">${board.ended.length} / ${board.papers.length} पेपर पूर्ण${pending ? '' : ' · अंतिम'}</span></div>
  ${board.ended.length ? `<p class="small muted">पेपरनुसार: ${board.ended.map((p, i) => `<a href="/leaderboard/paper/${p.id}">P${i + 1}</a>`).join(' · ')}</p>` : ''}
  ${boardTable(board.ended, board.rows, user?.id)}
</div>`}`;
}

function paperBoard({ paper, rows, user }) {
  return `
<p class="back"><a href="/leaderboard?batch=${paper.batch_id}">← मासिक लीडरबोर्ड</a></p>
<h1 class="page-title">${h(paper.title)}</h1>
<div class="card">
  ${rows.length ? `<div class="tbl-wrap"><table class="tbl board"><thead><tr><th>#</th><th>नाव</th><th>गुण</th><th>बरोबर</th><th>चूक</th><th class="hide-sm">वेळ</th></tr></thead><tbody>
  ${rows.map(r => `<tr class="${user && r.user_id === user.id ? 'me' : ''}"><td>${medal(r.rank)}</td><td class="nm">${h(r.name)}</td><td><b>${sc(r.score)}</b></td><td>${r.correct}</td><td>${r.wrong}</td><td class="hide-sm muted">${dur(r.time)}</td></tr>`).join('')}
  </tbody></table></div>` : `<p class="muted">निकाल नाहीत.</p>`}
</div>`;
}

// Default policy text, shown until the admin writes their own. Must be reviewed before launch.
const POLICY_DEFAULTS = {
  terms: { title: 'अटी व शर्ती (Terms & Conditions)', body: `1. KBP Maharashtra ऑनलाइन परीक्षा ही महाराष्ट्र पोलीस भरतीच्या तयारीसाठी सराव परीक्षा आहे. ही शासकीय परीक्षा नाही.
2. मासिक बॅच शुल्क वेबसाइटवर दाखवल्याप्रमाणे आहे. पेमेंट पडताळणीनंतरच बॅच सुरू होते.
3. एका खात्याचा वापर फक्त एका विद्यार्थ्याने करावा. खाते शेअर केल्यास किंवा गैरप्रकार आढळल्यास निकाल रद्द केला जाऊ शकतो.
4. मासिक ऑनलाइन टॉपर सर्वाधिक एकूण गुणांवर ठरतो. गुण समान असल्यास कमी एकूण वेळ घेणारा विद्यार्थी पुढे. बक्षिसाबाबत KBP चा निर्णय अंतिम राहील.
5. ऑफलाइन परीक्षेचा प्राइझ पूल फक्त ऑफलाइन परीक्षेसाठी आहे.
6. तांत्रिक अडचण (इंटरनेट, मोबाईल इ.) विद्यार्थ्याच्या बाजूने आल्यास KBP जबाबदार राहणार नाही.` },
  refund: { title: 'परतावा धोरण (Refund Policy)', body: `1. बॅच सुरू (पेमेंट मंजूर) झाल्यानंतर शुल्क परत मिळणार नाही.
2. पेमेंट पडताळता आले नाही आणि बॅच सुरू झाली नाही, तर KBP शी संपर्क साधा. योग्य पडताळणीनंतर रक्कम परत केली जाईल.
3. चुकून दोनदा पेमेंट झाल्यास, अतिरिक्त रक्कम पडताळणीनंतर परत केली जाईल.
परताव्यासाठी खालील संपर्कावर तुमचा ईमेल व UTR नंबर पाठवा.` },
  privacy: { title: 'गोपनीयता धोरण (Privacy Policy)', body: `1. आम्ही तुमचे नाव, ईमेल आयडी, मोबाईल नंबर, पेमेंट तपशील (UTR व स्क्रीनशॉट) आणि परीक्षेचे निकाल साठवतो.
2. ही माहिती फक्त परीक्षा घेणे, पेमेंट पडताळणी, निकाल व परीक्षेसंबंधी ईमेल/सूचना पाठवण्यासाठी वापरली जाते.
3. लीडरबोर्डवर फक्त तुमचे नाव आणि गुण दिसतात. ईमेल व मोबाईल नंबर सार्वजनिक केले जात नाहीत.
4. पेमेंट स्क्रीनशॉट फक्त KBP admin ला दिसतात.
5. तुमची माहिती आम्ही कोणालाही विकत नाही.
6. खाते किंवा माहिती हटवण्यासाठी KBP शी संपर्क साधा.` },
};

function policyPage({ kind, settings: s }) {
  const d = POLICY_DEFAULTS[kind];
  const body = s[`${kind}_text`] || d.body;
  return `<section class="card narrow policy">
    <h1>${h(d.title)}</h1>
    <div>${nl2br(body)}</div>
    ${s.contact_email || s.whatsapp_number ? `<p class="muted small">संपर्क: ${[s.contact_email, s.whatsapp_number].filter(Boolean).map(h).join(' · ')}</p>` : ''}
  </section>`;
}

// ================================================================== admin

const MSG_ICON = { ok: 'check', bad: 'x', clock: 'clock', award: 'award', message: 'chat', info: 'bell' };
const MSG_LINK = { '/pay': 'पुन्हा पेमेंट पाठवा', '/dashboard': 'माझ्या परीक्षा पहा' };
function inboxPage({ messages }) {
  return `
<h1 class="page-title">संदेश</h1>
${messages.length ? `<div class="inbox">${messages.map(m => `<article class="msg ${h(m.kind)}${m.read_at ? '' : ' new'}">
  <span class="msg-ic">${icon(MSG_ICON[m.kind] || 'bell')}</span>
  <div class="msg-main">
    <div class="msg-top"><h3>${h(m.title)}</h3>${m.read_at ? '' : '<span class="chip gold">नवीन</span>'}</div>
    <p>${nl2br(m.body)}</p>
    <div class="msg-foot"><time>${h(fmtIST(m.created_at))}</time>${m.url ? `<a href="${h(m.url)}">${MSG_LINK[m.url] || 'उत्तरतालिका पहा'} ${icon('arrow')}</a>` : ''}</div>
  </div></article>`).join('')}</div>`
    : `<div class="card empty">${icon('bell', 'big')}<h2>अजून कोणताही संदेश नाही</h2><p class="muted">पेमेंट, पेपर आणि निकालाचे अपडेट इथे दिसतील.</p></div>`}`;
}

function adminMessages({ sent, students, batches, values: v = { to: 'all', email: '', title: '', body: '' }, error }) {
  const opt = (val, label) => `<option value="${h(val)}"${v.to === val ? ' selected' : ''}>${h(label)}</option>`;
  return `${adminNav('/admin/messages')}
<h1 class="page-title">Messages</h1>
<div class="card">
  <h2>Send a message to students</h2>
  <p class="small muted">It appears in the student's inbox (संदेश) on the website. It is not sent by email. Payment, paper and result alerts are added automatically.</p>
  ${error ? `<div class="flash err"><span>${h(error)}</span></div>` : ''}
  <form method="post" action="/admin/messages" class="form">
    <label>Send to<select name="to" required>${opt('all', `All students (${students})`)}${batches.map(b => opt('batch:' + b.id, `${b.name}: approved students (${b.n})`)).join('')}${opt('one', 'One student (type the email below)')}</select></label>
    <label>Student email (only for one student)<input name="email" type="email" maxlength="120" value="${h(v.email)}"></label>
    <label>Title<input name="title" required maxlength="100" value="${h(v.title)}" placeholder="उदा. रविवारच्या पेपरची वेळ बदलली"></label>
    <label>Message<textarea name="body" rows="4" required maxlength="2000">${h(v.body)}</textarea></label>
    <button class="btn btn-gold">Send message</button>
  </form>
</div>
<div class="card">
  <h2>Sent messages</h2>
  ${sent.length ? sent.map(m => `<section class="paper-row"><div class="row-between"><div><b>${h(m.title)}</b><br><span class="small muted">${h(m.audience)} · ${h(fmtIST(m.created_at))} · read by ${m.seen} of ${m.sent_to}</span></div>
    <form method="post" action="/admin/messages/${m.id}/delete" class="inline" onsubmit="return confirm('Remove this message from every inbox?')"><button class="btn btn-sm btn-outline">Remove</button></form></div><p class="small" style="margin:8px 0 0">${nl2br(m.body)}</p></section>`).join('') : '<p class="muted">No messages sent yet.</p>'}
</div>`;
}

function adminNav(active) {
  const l = (href, label, ic) => `<a href="${href}" class="${active === href ? 'on' : ''}">${icon(ic)}${label}</a>`;
  return `<nav class="subnav">${l('/admin', 'Batches', 'grid')}${l('/admin/payments', 'Payments', 'rupee')}${l('/admin/users', 'Students', 'users')}${l('/admin/messages', 'Messages', 'bell')}${l('/admin/winners', 'Winners', 'award')}${l('/admin/content', 'Site content', 'edit')}${l('/admin/emails', 'Emails', 'mail')}</nav>`;
}

function adminHome({ batches, pendingCount, months, demo = [] }) {
  return `${adminNav('/admin')}
<h1 class="page-title">Admin</h1>
${pendingCount ? `<a class="flash ok alert-link" href="/admin/payments">${icon('rupee')}<span>${pendingCount} payment(s) waiting for approval →</span></a>` : ''}
${demo.length ? `<div class="card demo-card">
  <h2>Demo data is still on the website</h2>
  <p class="small">This will be deleted. Everything else stays, and a backup is saved first.</p>
  <ul class="small">${demo.map(x => `<li>${h(x)}</li>`).join('')}</ul>
  <form method="post" action="/admin/demo/delete" onsubmit="return confirm('Delete all demo data permanently?')"><button class="btn btn-red">Delete demo data</button></form>
</div>` : ''}
<div class="card">
  <h2>Batches</h2>
  ${batches.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Batch</th><th>Fee</th><th>Students</th><th>Papers</th><th>Status</th><th></th></tr></thead><tbody>
  ${batches.map(b => `<tr><td><a href="/admin/batch/${b.id}"><b>${h(b.name)}</b></a></td><td>₹${b.fee}</td><td>${b.approved} <span class="muted">(+${b.pending} pending)</span></td><td>${b.papers}</td><td>${b.is_open ? '<span class="chip ok">Open</span>' : '<span class="chip">Closed</span>'}</td>
    <td>${b.in_use ? `<a class="btn btn-sm btn-outline" href="/admin/batch/${b.id}">Open</a>` : `<form method="post" action="/admin/batch/${b.id}/delete" class="inline" onsubmit="return confirm('Delete this batch with all its papers and questions?')"><button class="btn btn-sm btn-red">Delete</button></form>`}</td></tr>`).join('')}
  </tbody></table></div>` : '<p class="muted">No batches yet. Create the first one below.</p>'}
</div>
<div class="card">
  <h2>New monthly batch</h2>
  <form method="post" action="/admin/batches" class="form grid-form">
    <label>Month<select name="month" required>${months.map(m => `<option value="${m.id}">${h(m.label)}: ${m.sundays.map(s => h(s.label)).join(', ')}</option>`).join('')}</select></label>
    <label>Papers start at (IST)<input name="time" type="time" value="11:00" required></label>
    <label>Duration (min)<input name="duration_min" type="number" min="5" max="300" value="90" required></label>
    <label>Fee (₹)<input name="fee" type="number" min="0" value="200" required></label>
    <label>Batch name (optional)<input name="name" maxlength="80" placeholder="Made from the month"></label>
    <label class="span2">Prize note (shown to students, optional)<input name="prize_note" maxlength="200" placeholder="मासिक ऑनलाइन टॉपरला ₹..."></label>
    <p class="span2 small muted">This creates the batch with one paper for each Sunday shown. Next, you upload a Word file for each paper.</p>
    <button class="btn btn-gold">Create batch</button>
  </form>
</div>`;
}

function paperFields(p = {}) {
  return `
    <label class="span2">Title<input name="title" required maxlength="100" value="${h(p.title || '')}" placeholder="रविवार पेपर 1"></label>
    <label>Start (IST)<input type="datetime-local" name="starts_at" required value="${p.starts_at ? toISTInput(p.starts_at) : ''}"></label>
    <label>Duration (min)<input type="number" name="duration_min" min="5" max="300" required value="${p.duration_min ?? 90}"></label>
    <label>Late entry allowed (min)<input type="number" name="late_min" min="0" max="120" required value="${p.late_min ?? 10}"></label>
    <label>Marks per question<input type="number" step="0.25" min="0.25" name="marks_per_q" required value="${p.marks_per_q ?? 1}"></label>
    <label>Negative marks per wrong<input type="number" step="0.25" min="0" name="negative" required value="${p.negative ?? 0}"></label>
    <label class="span2">Instructions (optional)<textarea name="instructions" rows="2" maxlength="1000">${h(p.instructions || '')}</textarea></label>`;
}

// Suggested details for "+ Add paper": the Sunday after the last paper, at the same time.
function nextPaper(papers, now) {
  const last = papers[papers.length - 1];
  const sunday = nextSundays(1, Math.max(now, last ? last.starts_at : 0))[0];
  const time = last ? toISTInput(last.starts_at).slice(11) : '11:00';
  return { title: `रविवार पेपर ${papers.length + 1} (${sunday.label})`, starts_at: Date.parse(`${sunday.iso}T${time}:00+05:30`), duration_min: last?.duration_min, late_min: last?.late_min, marks_per_q: last?.marks_per_q, negative: last?.negative };
}

function adminBatch({ batch, papers, enrollments, now, inUse }) {
  return `${adminNav('/admin')}
<p class="back"><a href="/admin">← All batches</a></p>
<h1 class="page-title">${h(batch.name)}</h1>
<div class="card">
  <h2>Batch settings</h2>
  <form method="post" action="/admin/batch/${batch.id}" class="form grid-form">
    <label>Name<input name="name" required maxlength="80" value="${h(batch.name)}"></label>
    <label>Fee (₹)<input name="fee" type="number" min="0" required value="${batch.fee}"></label>
    <label class="span2">Prize note<input name="prize_note" maxlength="200" value="${h(batch.prize_note || '')}"></label>
    <label class="span2 check"><input type="checkbox" name="is_open" ${batch.is_open ? 'checked' : ''}> Open for registration (the newest open batch is shown to students)</label>
    <button class="btn btn-gold">Save</button>
  </form>
  ${inUse ? `<details class="mt"><summary class="btn btn-sm btn-outline">Delete batch…</summary>
    <form method="post" action="/admin/batch/${batch.id}/delete" class="form mt"><div class="flash err"><span>Students have joined this batch. Deleting it also deletes their payments, answers and results for it. Their accounts stay.</span></div>
    <label>Type the batch name to confirm: ${h(batch.name)}<input name="confirm_name" required autocomplete="off"></label><button class="btn btn-red">Delete batch and results</button></form></details>` : `<form method="post" action="/admin/batch/${batch.id}/delete" class="mt" onsubmit="return confirm('Delete this batch with all its papers and questions?')"><button class="btn btn-sm btn-red">Delete batch</button></form>`}
</div>
<div class="card">
  <div class="row-between"><h2>Sunday papers</h2><a class="small" href="/static/sample-questions.docx" download>Sample Word file</a></div>
  <p class="small muted">Upload one Word file (.docx) with questions and answers for each Sunday. You check and edit the questions before they are saved.</p>
  ${papers.length ? papers.map(p => `<section class="paper-row">
    <div class="row-between">
      <div><b>${h(p.title)}</b><br><span class="small muted">${h(fmtIST(p.starts_at))} · ${p.duration_min} min${p.submitted ? ` · ${p.submitted} submitted` : ''}</span></div>
      <div class="row-end">${now < p.starts_at ? '<span class="chip">Upcoming</span>' : now < p.ends_at ? '<span class="chip ok">LIVE</span>' : '<span class="chip">Ended</span>'}
        ${p.qcount ? `<span class="chip ok">${p.qcount} questions</span>` : '<span class="chip bad">No questions yet</span>'}</div>
    </div>
    <div class="row-between paper-acts">
      <form method="post" action="/admin/paper/${p.id}/import" enctype="multipart/form-data" class="paper-up">
        <input type="file" name="doc" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" required aria-label="Word file for ${h(p.title)}">
        <button class="btn btn-sm ${p.qcount ? 'btn-outline' : 'btn-gold'}">${p.qcount ? 'Upload again' : 'Upload Word file'}</button>
      </form>
      <div class="row-end"><a class="btn btn-sm btn-outline" href="/admin/paper/${p.id}">Edit paper</a>
        ${p.started ? '' : `<form method="post" action="/admin/paper/${p.id}/delete" class="inline" onsubmit="return confirm('Delete this paper and all its questions?')"><button class="btn btn-sm btn-red">Delete</button></form>`}</div>
    </div>
  </section>`).join('') : '<p class="muted">No papers yet.</p>'}
  <details class="mt"><summary class="btn btn-outline btn-sm">+ Add paper</summary>
    <form method="post" action="/admin/batch/${batch.id}/papers" enctype="multipart/form-data" class="form grid-form mt">
      <label class="span2">Word file with questions and answers (.docx)<br><input type="file" name="doc" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"></label>
      ${paperFields(nextPaper(papers, now))}<button class="btn btn-gold">Add paper and check questions</button></form>
  </details>
</div>
<div class="card">
  <h2>Students (${enrollments.filter(e => e.status === 'approved').length} approved)</h2>
  <form method="post" action="/admin/batch/${batch.id}/enroll" class="form inline-form">
    <input name="email" type="email" required maxlength="120" placeholder="Student email (already registered)">
    <input name="utr" maxlength="40" placeholder="Note e.g. CASH / UTR">
    <button class="btn btn-outline">Add &amp; approve</button>
  </form>
  ${enrollmentTable(enrollments)}
</div>`;
}

function enrollmentTable(rows, showBatch = false) {
  if (!rows.length) return '<p class="muted">None.</p>';
  return `<div class="tbl-wrap"><table class="tbl stack"><thead><tr><th>Student</th>${showBatch ? '<th>Batch</th>' : ''}<th>UTR</th><th>Screenshot</th><th>Submitted</th><th>Status</th><th></th></tr></thead><tbody>
  ${rows.map(e => `<tr><td><b>${h(e.name)}</b><br><span class="small muted">${h(e.email)}</span><br><span class="small mono">${h(e.mobile || '')}</span></td>${showBatch ? `<td>${h(e.batch_name)}</td>` : ''}
    <td class="mono">${h(e.utr || '')}</td>
    <td>${e.screenshot ? `<a href="/admin/screenshot/${h(e.screenshot)}" target="_blank" rel="noopener"><img class="thumb" src="/admin/screenshot/${h(e.screenshot)}" alt="payment screenshot"></a>` : '<span class="muted small">–</span>'}</td>
    <td class="small">${h(fmtIST(e.created_at))}</td>
    <td><span class="chip ${e.status === 'approved' ? 'ok' : e.status === 'rejected' ? 'bad' : 'gold'}">${e.status}</span></td>
    <td class="actions">
      ${e.status !== 'approved' ? `<form method="post" action="/admin/enrollment/${e.id}/approve" class="inline"><button class="btn btn-sm btn-gold">Approve</button></form>` : ''}
      ${e.status !== 'rejected' ? `<form method="post" action="/admin/enrollment/${e.id}/reject" class="inline"><input name="note" placeholder="reason" maxlength="100" class="tiny"><button class="btn btn-sm btn-outline">Reject</button></form>` : ''}
    </td></tr>`).join('')}
  </tbody></table></div>`;
}

function adminPayments({ pending, recent }) {
  return `${adminNav('/admin/payments')}
<h1 class="page-title">Payments</h1>
<div class="card"><h2>Waiting for approval (${pending.length})</h2>
<p class="small muted">Match each UTR and screenshot with the UPI app or bank statement before approving. A screenshot alone can be edited, so always check the UTR.</p>
${enrollmentTable(pending, true)}</div>
<div class="card"><h2>Recently reviewed</h2>${enrollmentTable(recent, true)}</div>`;
}

const SAMPLE_Q = `1. महाराष्ट्राची राजधानी कोणती?
A) मुंबई
B) पुणे
C) नागपूर
D) नाशिक
Ans: A
Exp: मुंबई ही महाराष्ट्राची राजधानी आहे.

2. 25 × 4 = ?
A) 90
B) 100
C) 110
D) 120
Ans: B`;

// The editable fields of one question (Word review page and edit page).
function questionFields(x) {
  return `${x.issues?.length ? `<div class="flash err"><div>${x.issues.map(h).join('<br>')}</div></div>` : ''}
    <label>Question<textarea name="text" rows="${Math.min(10, Math.max(2, x.text.split('\n').length + 1))}" required>${h(x.text)}</textarea></label>
    <div class="qopts">${['A', 'B', 'C', 'D'].map(l => `<label>${l}<input name="${l.toLowerCase()}" value="${h(x[l.toLowerCase()])}" required></label>`).join('')}</div>
    <div class="qans"><label>Correct answer<select name="correct" required><option value="">Choose…</option>${['A', 'B', 'C', 'D'].map(l => `<option${l === x.correct ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
    <label>Explanation (optional)<textarea name="explanation" rows="1">${h(x.explanation)}</textarea></label></div>`;
}

function adminImportReview({ paper, questions, warnings = [], ignored = [], errors = [], existing, attempted, started, replace }) {
  const bad = questions.filter(x => x.issues.length).length;
  return `${adminNav('/admin')}
<p class="back"><a href="/admin/paper/${paper.id}">← ${h(paper.title)}</a></p>
<h1 class="page-title">Check questions</h1>
<div class="card">
  <p><b><span id="qcount">${questions.length}</span> questions found.</b> ${bad ? `<span class="chip bad">${bad} need your attention</span>` : '<span class="chip ok">All have an answer</span>'}</p>
  <p class="small muted">Nothing is saved yet. Check every question and answer, edit what is wrong, then press Save at the bottom.</p>
  ${errors.length ? `<div class="flash err"><div>${errors.map(h).join('<br>')}</div></div>` : ''}
  ${warnings.length ? `<div class="flash err"><div>${warnings.map(h).join('<br>')}</div></div>` : ''}
  ${started ? '<div class="flash err"><span>This paper has already started. Adding questions now affects students currently writing it.</span></div>' : ''}
  ${bad ? '<p class="small">Go to: ' + questions.map((x, i) => (x.issues.length ? `<a href="#q${i + 1}">${i + 1}</a>` : '')).filter(Boolean).join(', ') + '</p>' : ''}
  ${ignored.length ? `<details class="mt"><summary class="btn btn-outline btn-sm">Text not used (${ignored.length} lines)</summary><p class="small muted">Headings and instructions are normally here. If you see a question, add it by hand.</p><pre class="sample">${h(ignored.join('\n'))}</pre></details>` : ''}
</div>
<form method="post" action="/admin/paper/${paper.id}/import/save" class="form" id="review">
  ${questions.map((x, i) => `<section class="card qedit${x.issues.length ? ' bad' : ''}" id="q${i + 1}">
    <div class="row-between"><h2>${i + 1}</h2><button type="button" class="btn btn-sm btn-outline" data-remove-q>Remove</button></div>
    ${questionFields(x)}</section>`).join('')}
  <div class="card">
    ${existing ? (attempted
      ? `<p class="small muted">This paper already has ${existing} questions. These will be added after them.</p>`
      : `<label class="check"><input type="checkbox" name="replace"${replace ? ' checked' : ''}> Delete the ${existing} questions already in this paper and use these instead (otherwise these are added after them)</label>`) : ''}
    <button class="btn btn-gold">Save questions</button>
    <a class="btn btn-outline" href="/admin/paper/${paper.id}">Cancel</a>
  </div>
</form>`;
}

function adminQuestionEdit({ paper, id, x, attempted }) {
  return `${adminNav('/admin')}
<p class="back"><a href="/admin/paper/${paper.id}">← ${h(paper.title)}</a></p>
<h1 class="page-title">Edit question</h1>
<div class="card">
  ${attempted ? '<div class="flash err"><span>Students have already attempted this paper. If you change the correct answer, or swap the options, their marks are calculated again.</span></div>' : ''}
  <form method="post" action="/admin/question/${id}/edit" class="form">${questionFields(x)}
    <button class="btn btn-gold">Save</button> <a class="btn btn-outline" href="/admin/paper/${paper.id}">Cancel</a></form>
</div>`;
}

function adminPaper({ paper, batch, questions, attempts, paste, errors, now }) {
  const started = now >= paper.starts_at;
  return `${adminNav('/admin')}
<p class="back"><a href="/admin/batch/${batch.id}">← ${h(batch.name)}</a></p>
<h1 class="page-title">${h(paper.title)}</h1>
<p class="muted">${h(fmtIST(paper.starts_at))} → closes ${h(fmtIST(paper.ends_at, false))} · ${questions.length} questions · ${attempts.length} attempts</p>

<div class="card">
  <h2>Paper details</h2>
  <form method="post" action="/admin/paper/${paper.id}" class="form grid-form">${paperFields(paper)}<button class="btn btn-gold">Save details</button></form>
  ${!attempts.length ? `<form method="post" action="/admin/paper/${paper.id}/delete" class="mt" onsubmit="return confirm('Delete this paper and all its questions?')"><button class="btn btn-sm btn-red">Delete paper</button></form>` : ''}
</div>

<div class="card">
  <h2>Add questions from a Word file</h2>
  <p class="small muted">Upload the question paper with its answers (.docx). The website makes the MCQs, and you check and edit them before they are saved. Answers can be under each question (<b>उत्तर: B</b>) or in an answer key at the end.</p>
  <form method="post" action="/admin/paper/${paper.id}/import" enctype="multipart/form-data" class="form">
    <label>Word file (.docx, max 20 MB)<input type="file" name="doc" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" required></label>
    <button class="btn btn-gold">Upload and check</button>
    <a class="btn btn-outline" href="/static/sample-questions.docx" download>Sample Word file</a>
  </form>
</div>

<div class="card">
  <h2>Add questions (paste)</h2>
  ${started ? '<div class="flash err"><span>This paper has already started. Adding questions now affects students currently writing it.</span></div>' : ''}
  <p class="small muted">Paste any number of questions with a <b>blank line</b> between them. Marathi and English both work. Format:</p>
  <pre class="sample">${h(SAMPLE_Q)}</pre>
  ${errors?.length ? `<div class="flash err"><div><b>Nothing was saved. Fix these and try again:</b><ul>${errors.map(e => `<li>${h(e)}</li>`).join('')}</ul></div></div>` : ''}
  <form method="post" action="/admin/paper/${paper.id}/questions" class="form">
    <textarea name="paste" rows="14" required placeholder="Paste questions here…">${h(paste || '')}</textarea>
    <label class="check"><input type="checkbox" name="replace"> Replace all existing questions (otherwise they are added at the end)</label>
    <button class="btn btn-gold">Save questions</button>
  </form>
</div>

<div class="card">
  <h2>Questions (${questions.length})</h2>
  ${questions.length ? `<ol class="qlist">${questions.map(x => `<li>
    <div>${nl2br(x.text)}</div>
    <div class="small">${['A', 'B', 'C', 'D'].map((l, i) => `<span class="${x.correct === l ? 'correct' : ''}">${l}) ${h([x.opt_a, x.opt_b, x.opt_c, x.opt_d][i])}</span>`).join(' · ')}</div>
    <div class="row-end qactions">
      <form method="post" action="/admin/question/${x.id}/answer" class="inline">Answer:
        <select name="correct">${['A', 'B', 'C', 'D'].map(l => `<option ${l === x.correct ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <button class="btn btn-sm btn-outline">Update</button></form>
      <a class="btn btn-sm btn-outline" href="/admin/question/${x.id}/edit">Edit</a>
      <form method="post" action="/admin/question/${x.id}/delete" class="inline" onsubmit="return confirm('Delete this question?')"><button class="btn btn-sm btn-outline">Delete</button></form>
    </div></li>`).join('')}</ol>` : '<p class="muted">No questions yet.</p>'}
</div>

<div class="card">
  <h2>Attempts</h2>
  ${attempts.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>#</th><th>Student</th><th>Marks</th><th>✔</th><th>✘</th><th>Time</th><th>Tab switches</th></tr></thead><tbody>
  ${attempts.map(a => `<tr><td>${a.rank ?? ''}</td><td><b>${h(a.name)}</b><br><span class="small muted">${h(a.email)}</span></td><td><b>${a.submitted_at ? sc(a.score) : '<span class="chip ok">writing…</span>'}</b></td><td>${a.correct ?? ''}</td><td>${a.wrong ?? ''}</td><td>${a.submitted_at ? dur(a.submitted_at - a.started_at) : ''}</td><td>${a.tab_switches > 5 ? `<span class="chip bad">${a.tab_switches}</span>` : a.tab_switches}</td></tr>`).join('')}
  </tbody></table></div>` : '<p class="muted">No attempts yet.</p>'}
</div>`;
}

function adminUsers({ users, search }) {
  return `${adminNav('/admin/users')}
<h1 class="page-title">Students</h1>
<div class="card">
  <p class="small muted">A new password needs 8 or more characters (10 for admins) with a letter and a number. It cannot be an easy one such as police123, or contain the person's name, email or mobile number.</p>
  <form method="get" class="form inline-form"><input name="q" value="${h(search)}" placeholder="Search name, email or mobile"><button class="btn btn-outline">Search</button></form>
  <div class="tbl-wrap"><table class="tbl"><thead><tr><th>Student</th><th>Role</th><th>Joined</th><th>Reset password</th></tr></thead><tbody>
  ${users.map(u => `<tr><td><b>${h(u.name)}</b><br><span class="small muted">${h(u.email)}</span><br><span class="small mono">${h(u.mobile || '')}</span></td><td>${u.role}</td><td class="small">${h(fmtIST(u.created_at))}</td>
  <td><form method="post" action="/admin/user/${u.id}/password" class="inline"><input name="password" minlength="${u.role === 'admin' ? 10 : 8}" maxlength="100" required autocomplete="off" placeholder="new password" class="tiny"><button class="btn btn-sm btn-outline">Set</button></form></td></tr>`).join('')}
  </tbody></table></div>
  ${users.length === 200 ? '<p class="small muted">Showing first 200. Use search.</p>' : ''}
</div>`;
}

function adminWinners({ winners }) {
  return `${adminNav('/admin/winners')}
<h1 class="page-title">Winners</h1>
<p class="muted">Winners appear in the "आमचे विजेते" section on the home page. Get each winner's permission before publishing their photo.</p>
<div class="card">
  <h2>Add winner</h2>
  <form method="post" action="/admin/winners" enctype="multipart/form-data" class="form grid-form">
    <label>Name<input name="name" required maxlength="80"></label>
    <label>Title<input name="title" maxlength="100" placeholder="जानेवारी 2027 · ऑनलाइन टॉपर"></label>
    <label>Score<input name="score" maxlength="40" placeholder="346 / 400"></label>
    <label>Prize<input name="prize" maxlength="80" placeholder="₹2,000 रोख बक्षीस"></label>
    <label>Order (lower shows first)<input name="position" type="number" value="0"></label>
    <label>Photo (JPG/PNG, max 5 MB)<input type="file" name="photo" accept="image/jpeg,image/png,image/webp"></label>
    <button class="btn btn-gold">Add winner</button>
  </form>
</div>
<div class="card">
  <h2>Published winners (${winners.length})</h2>
  ${winners.length ? `<div class="winners admin">${winners.map(w => `<figure class="winner">
    <div class="w-photo">${w.photo ? `<img src="/uploads/${h(w.photo)}" alt="">` : icon('user')}</div>
    <figcaption><b>${h(w.name)}</b><span>${h(w.title || '')}</span><div class="w-meta">${w.score ? `<em>${h(w.score)}</em>` : ''}${w.prize ? `<em class="gold">${h(w.prize)}</em>` : ''}</div>
    <small class="muted">Order: ${w.position}</small>
    <form method="post" action="/admin/winners/${w.id}/delete" onsubmit="return confirm('Remove this winner?')"><button class="btn btn-sm btn-outline">Remove</button></form></figcaption>
  </figure>`).join('')}</div>` : '<p class="muted">No winners yet.</p>'}
</div>`;
}

const CONTENT_GROUPS = [
  ['Home page', [
    ['announcement', 'Announcement banner (top of every page; empty = hidden)', 'input'],
    ['hero_badge', 'Hero badge', 'input'],
    ['hero_title', 'Hero heading', 'input'],
    ['hero_text', 'Hero text', 'textarea'],
  ]],
  ['Prize', [
    ['prize_title', 'Prize heading', 'input'],
    ['prize_amount', 'Prize amount (e.g. ₹2,000 रोख + ट्रॉफी; empty = hidden)', 'input'],
    ['prize_text', 'Prize details', 'textarea'],
    ['offline_note', 'Offline prize note', 'textarea'],
  ]],
  ['Contact', [
    ['instagram_url', 'Instagram link (https://instagram.com/...)', 'input'],
    ['whatsapp_number', 'WhatsApp number', 'input'],
    ['contact_email', 'Contact email', 'input'],
  ]],
  ['Payment (UPI)', [
    ['upi_id', 'UPI ID (QR is generated automatically with the batch fee)', 'input'],
    ['payee_name', 'Payee name shown to students', 'input'],
  ]],
  ['FAQ', [
    ['faq', 'Questions and answers. Start lines with "Q:" and "A:", blank line between them.', 'textarea-lg'],
  ]],
  ['Policies (empty = standard draft text)', [
    ['terms_text', 'Terms & Conditions', 'textarea-lg'],
    ['refund_text', 'Refund Policy', 'textarea-lg'],
    ['privacy_text', 'Privacy Policy', 'textarea-lg'],
  ]],
];

function adminContent({ settings: s }) {
  const field = ([k, label, type]) => type.startsWith('textarea')
    ? `<label class="span2">${label}<textarea name="${k}" rows="${type === 'textarea-lg' ? 8 : 3}" maxlength="5000">${h(s[k] || '')}</textarea></label>`
    : `<label class="span2">${label}<input name="${k}" value="${h(s[k] || '')}" maxlength="300"></label>`;
  return `${adminNav('/admin/content')}
<h1 class="page-title">Site content</h1>
<p class="muted">Changes appear on the website immediately. <a href="/" target="_blank">Open home page ↗</a></p>
<form method="post" action="/admin/content" class="form">
  ${CONTENT_GROUPS.map(([title, fields]) => `<div class="card"><h2>${title}</h2>
    ${title.startsWith('Policies') ? '<div class="flash err"><span>The default policy text is a draft. Have a lawyer or accountant review the Terms, Refund and Privacy text before you start taking fees.</span></div>' : ''}
    <div class="grid-form">${fields.map(field).join('')}</div></div>`).join('')}
  <div class="save-bar"><button class="btn btn-gold btn-lg">Save all changes</button></div>
</form>
<div class="card" id="qr">
  <h2>Custom UPI QR image (optional)</h2>
  <p class="small muted">Leave empty to use the automatic QR (recommended: it fills in the ₹ amount). Upload your shop/merchant QR only if you want to use that instead. A full poster or screenshot is fine: only the QR code is shown to students.</p>
  ${customQrInfo(s)}
  ${s.qr_image ? `<form method="post" action="/admin/content/qr/delete" class="mt"><button class="btn btn-sm btn-outline">Remove custom QR</button></form>` : ''}
  <form method="post" action="/admin/content/qr" enctype="multipart/form-data" class="form inline-form mt">
    <input type="file" name="qr" accept="image/jpeg,image/png,image/webp" required>
    <button class="btn btn-outline">Upload QR</button>
  </form>
</div>`;
}

// What the uploaded QR contains, so the admin can check who receives the money.
function customQrInfo(s) {
  if (!s.qr_image) return '';
  if (!s.qr_data) return `<img src="/uploads/${h(s.qr_image)}" alt="" class="qr-preview" id="qr-src"><p class="small" id="qr-msg">Reading the QR code…</p><script src="/static/jsqr.js" defer></script><script src="/static/qr-admin.js" defer></script>`;
  const p = new URLSearchParams(s.qr_data.slice(s.qr_data.indexOf('?') + 1)), pa = p.get('pa') || '';
  return `<img src="/pay/custom-qr.svg?v=${h(s.qr_image)}" alt="UPI QR code" class="qr-preview">
    <p class="small">Money paid with this QR goes to: <b>${h(p.get('pn') || '')}</b> <span class="mono">${h(pa)}</span></p>
    ${s.upi_id && pa && pa.toLowerCase() !== s.upi_id.trim().toLowerCase() ? `<div class="flash err"><span>The UPI ID above (${h(s.upi_id)}) is different from the one in this QR. Students using the pay button would pay a different account.</span></div>` : ''}`;
}

function forgotForm({ email = '', error, sent }) {
  return `
<section class="auth"><div class="auth-card card">
  <img src="/static/logo-192.png" alt="" class="auth-logo" width="88" height="88">
  <h1>पासवर्ड विसरलात?</h1>
  ${sent ? `
    <div class="flash ok">${icon('mail')}<span>जर <b>${h(email)}</b> नोंदणीकृत असेल, तर पासवर्ड बदलण्याची लिंक त्या ईमेलवर पाठवली आहे. Inbox आणि Spam फोल्डर तपासा. लिंक 1 तास वैध आहे.</span></div>
    <a class="btn btn-outline btn-block" href="/login">लॉगिन पेजवर जा</a>` : `
    <p class="muted center">तुमचा नोंदणीकृत ईमेल आयडी लिहा. आम्ही पासवर्ड बदलण्याची लिंक पाठवू.</p>
    ${error ? `<div class="flash err"><span>${h(error)}</span></div>` : ''}
    <form method="post" action="/forgot" class="form">
      <label>ईमेल आयडी<input name="email" type="email" required maxlength="120" autocomplete="email" inputmode="email" autocapitalize="none" value="${h(email)}" placeholder="name@example.com"></label>
      <button class="btn btn-gold btn-block btn-lg">लिंक पाठवा</button>
    </form>
    <p class="muted center small"><a href="/login">← लॉगिन</a></p>`}
</div></section>`;
}

function resetForm({ token, invalid, error, user }) {
  return `
<section class="auth"><div class="auth-card card">
  <img src="/static/logo-192.png" alt="" class="auth-logo" width="88" height="88">
  <h1>नवीन पासवर्ड</h1>
  ${invalid ? `
    <div class="flash err"><span>ही लिंक चुकीची आहे, वापरली गेली आहे किंवा तिची मुदत (1 तास) संपली आहे.</span></div>
    <a class="btn btn-gold btn-block" href="/forgot">नवीन लिंक मागवा</a>` : `
    ${error ? `<div class="flash err"><span>${h(error)}</span></div>` : ''}
    <form method="post" action="/reset" class="form">
      <input type="hidden" name="token" value="${h(token)}">
      ${newPassword({ label: 'नवीन पासवर्ड', user })}
      <button class="btn btn-gold btn-block btn-lg">पासवर्ड बदला</button>
    </form>`}
</div></section>`;
}

const EMAIL_KINDS = [
  ['Welcome', 'when a student registers'],
  ['Payment received', 'to the student, when they submit UTR + screenshot'],
  ['New payment', 'to every admin, when a student submits a payment'],
  ['Admission confirmed / payment rejected', 'when an admin approves or rejects'],
  ['Paper reminder', 'a few hours before each paper, to approved students'],
  ['Result', 'after each paper closes: marks, rank, monthly total'],
  ['Password reset', 'from the "पासवर्ड विसरलात?" link on the login page'],
];

function adminEmails({ configured, via, from, siteUrl, previewDir, stats, recent, check, me }) {
  const statusChip = s => `<span class="chip ${s === 'sent' ? 'ok' : s === 'failed' ? 'bad' : s === 'pending' ? 'gold' : ''}">${s}</span>`;
  return `${adminNav('/admin/emails')}
<h1 class="page-title">Emails</h1>
<div class="card">
  <div class="row-between"><h2>Sending status</h2>${configured ? `<span class="chip ok">Sending through ${h(via)}</span>` : '<span class="chip gold">Preview mode: not sending</span>'}</div>
  ${configured
    ? `<p>Emails are sent from <b>${h(from)}</b>. Links in emails point to <b>${h(siteUrl)}</b>.</p>
       <p><a class="btn btn-outline btn-sm" href="/admin/emails?check=1">Check connection</a></p>
       ${check ? `<div class="flash ${check.ok ? 'ok' : 'err'}"><span>${h(check.msg)}</span></div>` : ''}`
    : `<div class="flash err"><span>No email is being sent yet. Emails are saved as files in <span class="mono">${h(previewDir)}</span> so you can open them and check how they look. To send for real, add the email settings and restart: in <span class="mono">app/.env</span> on your own computer, or under Environment on your hosting. See <span class="mono">.env.example</span> for the names.</span></div>`}
  <div class="stats mt">
    <div><b>${stats.sent || 0}</b><span>Sent</span></div>
    <div><b>${stats.pending || 0}</b><span>Waiting</span></div>
    <div><b>${stats.failed || 0}</b><span>Failed</span></div>
    <div><b>${stats.preview || 0}</b><span>Preview only</span></div>
  </div>
  <form method="post" action="/admin/emails/test" class="form inline-form">
    <input name="to" type="email" required value="${h(me)}" placeholder="email">
    <button class="btn btn-gold">Send test email</button>
  </form>
</div>
<div class="card">
  <h2>Emails the site sends automatically</h2>
  <div class="tbl-wrap"><table class="tbl"><tbody>${EMAIL_KINDS.map(([a, b]) => `<tr><td><b>${a}</b></td><td class="muted">${b}</td></tr>`).join('')}</tbody></table></div>
</div>
<div class="card">
  <h2>Recent emails</h2>
  ${recent.length ? `<div class="tbl-wrap"><table class="tbl stack"><thead><tr><th>To</th><th>Subject</th><th>Status</th><th>Queued</th><th></th></tr></thead><tbody>
  ${recent.map(m => `<tr><td><b>${h(m.to_email)}</b></td><td>${h(m.subject)}</td><td>${statusChip(m.status)}${m.last_error ? `<br><span class="small" style="color:var(--bad)">${h(m.last_error)}</span>` : ''}</td><td class="small muted">${h(fmtIST(m.created_at))}</td>
  <td class="actions"><a class="btn btn-sm btn-outline" href="/admin/emails/${m.id}/view" target="_blank">View</a> ${m.status === 'failed' ? `<form method="post" action="/admin/emails/${m.id}/retry" class="inline"><button class="btn btn-sm btn-outline">Retry</button></form>` : ''}</td></tr>`).join('')}
  </tbody></table></div>` : '<p class="muted">No emails yet.</p>'}
</div>`;
}

function errorPage(msg) {
  return `<section class="card narrow center empty"><h1>${h(msg)}</h1><a class="btn btn-gold" href="/">मुख्यपृष्ठ</a></section>`;
}

function nextSundays(n, from = Date.now()) {
  const out = [];
  const d = new Date(from + 5.5 * 3600e3);
  d.setUTCHours(0, 0, 0, 0);
  do { d.setUTCDate(d.getUTCDate() + 1); } while (d.getUTCDay() !== 0);
  for (let i = 0; i < n; i++) {
    out.push({ iso: d.toISOString().slice(0, 10), label: d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }) });
    d.setUTCDate(d.getUTCDate() + 7);
  }
  return out;
}

module.exports = {
  h, layout, home, authForm, dashboard, payPage, examStart, examRoom, resultPending, result, leaderboard, paperBoard,
  policyPage, forgotForm, resetForm, adminEmails, adminHome, adminBatch, adminPayments, adminPaper, adminImportReview, adminQuestionEdit, inboxPage, adminMessages, adminUsers, adminWinners, adminContent,
  CONTENT_GROUPS, errorPage, nextSundays,
};
