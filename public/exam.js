(function () {
  'use strict';
  var D = JSON.parse(document.getElementById('exam-data').textContent);
  var L = ['A', 'B', 'C', 'D'];
  var skew = D.serverNow - Date.now();            // server clock minus device clock
  var lsKey = 'kbp-attempt-' + D.attemptId;
  var answers = {}, marked = {}, cur = 0, tabSwitches = D.tabSwitches || 0;
  var dirty = false, saving = false, submitted = false, saveTimer = null;

  // Restore: server answers, unless this phone has changes the server never received (e.g. no internet).
  try {
    var local = JSON.parse(localStorage.getItem(lsKey) || '{}');
    answers = local.unsaved && local.answers ? local.answers : Object.assign({}, D.answers || {});
    marked = local.marked || {};
    if (typeof local.cur === 'number' && local.cur < D.questions.length) cur = local.cur;
    if (local.unsaved) dirty = true;
  } catch (e) { answers = Object.assign({}, D.answers || {}); }

  var $ = function (id) { return document.getElementById(id); };
  var qnum = $('qnum'), qtext = $('qtext'), opts = $('opts'), pgrid = $('pgrid'), counts = $('counts'), saveState = $('saveState'), timer = $('timer');

  function backup() { try { localStorage.setItem(lsKey, JSON.stringify({ answers: answers, marked: marked, cur: cur, unsaved: dirty || saving })); } catch (e) {} }

  function renderQuestion() {
    var q = D.questions[cur];
    qnum.textContent = 'प्रश्न ' + (cur + 1) + ' / ' + D.questions.length;
    qtext.textContent = q.text;
    opts.innerHTML = '';
    q.o.forEach(function (text, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'opt' + (answers[q.id] === L[i] ? ' sel' : '');
      var k = document.createElement('span'); k.className = 'k'; k.textContent = L[i];
      var t = document.createElement('span'); t.textContent = text;
      b.appendChild(k); b.appendChild(t);
      b.onclick = function () { answers[q.id] = L[i]; changed(); renderQuestion(); };
      opts.appendChild(b);
    });
    $('markBtn').textContent = marked[q.id] ? '★ Review' : '☆ Review';
    $('markBtn').classList.toggle('on', !!marked[q.id]);
    $('prevBtn').disabled = cur === 0;
    $('nextBtn').textContent = cur === D.questions.length - 1 ? 'सेव्ह ✓' : 'सेव्ह व पुढे →';
    renderPalette();
  }

  function renderPalette() {
    pgrid.innerHTML = '';
    var a = 0, m = 0;
    D.questions.forEach(function (q, i) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = i + 1;
      var cls = [];
      if (answers[q.id]) { cls.push('ans'); a++; }
      if (marked[q.id]) { cls.push('mark'); m++; }
      if (i === cur) cls.push('cur');
      b.className = cls.join(' ');
      b.onclick = function () { cur = i; backup(); renderQuestion(); window.scrollTo(0, 0); };
      pgrid.appendChild(b);
    });
    counts.textContent = a + ' उत्तरे दिली · ' + (D.questions.length - a) + ' बाकी' + (m ? ' · ' + m + ' review' : '');
    $('jumpCount').textContent = a + '/' + D.questions.length;
  }

  function changed() { dirty = true; backup(); scheduleSave(400); }
  function scheduleSave(ms) { clearTimeout(saveTimer); saveTimer = setTimeout(save, ms); }

  function post(url, body) {
    return fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { return { status: r.status, body: j }; }); });
  }

  function save() {
    if (!dirty || submitted) return;
    if (saving) { scheduleSave(500); return; }
    saving = true; dirty = false;
    saveState.textContent = 'सेव्ह होत आहे…'; saveState.className = 'save-state';
    post('/api/attempts/' + D.attemptId + '/save', { answers: answers, tabSwitches: tabSwitches })
      .then(function (r) {
        saving = false;
        if (r.status === 409) { finish(); return; }
        if (r.status === 401) { dirty = true; backup(); needLogin(); return; }
        if (r.status !== 200) throw new Error('save failed');
        backup();
        saveState.textContent = 'सेव्ह ✓'; saveState.className = 'save-state ok';
      })
      .catch(function () {
        saving = false; dirty = true; backup();
        saveState.textContent = 'इंटरनेट नाही – पुन्हा प्रयत्न'; saveState.className = 'save-state bad';
        scheduleSave(4000);
      });
  }

  function submit() {
    if (submitted) return;
    submitted = true;
    clearTimeout(saveTimer);
    saveState.textContent = 'सबमिट होत आहे…';
    var tries = 0;
    (function attempt() {
      post('/api/attempts/' + D.attemptId + '/submit', { answers: answers, tabSwitches: tabSwitches })
        .then(function (r) { if (r.status === 401) { submitted = false; dirty = true; backup(); needLogin(); return; } if (r.status !== 200) throw new Error(); finish(r.body.next); })
        .catch(function () {
          tries++;
          saveState.textContent = 'इंटरनेट नाही – पुन्हा सबमिट (' + tries + ')';
          saveState.className = 'save-state bad';
          setTimeout(attempt, 3000);
        });
    })();
  }

  // Logged out in the middle of the paper (password changed, or logged out in another tab).
  function needLogin() {
    saveState.innerHTML = '<a href="/login?next=' + encodeURIComponent('/exam/' + D.paperId) + '">पुन्हा लॉगिन करा</a>';
    saveState.className = 'save-state bad';
    window.removeEventListener('beforeunload', warn);
  }

  function finish(next) {
    submitted = true;
    try { localStorage.removeItem(lsKey); } catch (e) {}
    window.removeEventListener('beforeunload', warn);
    location.href = next || ('/result/' + D.paperId);
  }

  // Timer (server-authoritative deadline)
  function tick() {
    var left = D.deadline - (Date.now() + skew);
    if (left <= 0) { timer.textContent = '00:00'; if (!submitted) submit(); return; }
    var s = Math.floor(left / 1000), hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
    timer.textContent = (hh ? hh + ':' : '') + String(mm).padStart(2, '0') + ':' + String(ss).padStart(2, '0');
    timer.className = 'timer' + (left < 5 * 60e3 ? ' warn' : '');
    setTimeout(tick, 1000 - (Date.now() % 1000) + 5);
  }

  // Buttons
  $('prevBtn').onclick = function () { if (cur > 0) { cur--; backup(); renderQuestion(); } };
  $('nextBtn').onclick = function () { save(); if (cur < D.questions.length - 1) { cur++; backup(); renderQuestion(); window.scrollTo(0, 0); } };
  $('clearBtn').onclick = function () { delete answers[D.questions[cur].id]; changed(); renderQuestion(); };
  $('markBtn').onclick = function () { var id = D.questions[cur].id; if (marked[id]) delete marked[id]; else marked[id] = 1; backup(); renderQuestion(); };
  $('submitBtn').onclick = function () {
    var a = D.questions.filter(function (q) { return answers[q.id]; }).length;
    $('confirmText').textContent = 'तुम्ही ' + D.questions.length + ' पैकी ' + a + ' प्रश्नांची उत्तरे दिली. ' +
      (a < D.questions.length ? (D.questions.length - a) + ' प्रश्न बाकी आहेत. ' : '') + 'सबमिट केल्यानंतर उत्तरे बदलता येणार नाहीत.';
    $('confirmModal').hidden = false;
  };
  $('cancelSubmit').onclick = function () { $('confirmModal').hidden = true; };
  $('doSubmit').onclick = function () { $('confirmModal').hidden = true; submit(); };

  document.addEventListener('visibilitychange', function () {
    if (document.hidden && !submitted) { tabSwitches++; dirty = true; scheduleSave(0); }
  });
  function warn(e) { if (!submitted) { e.preventDefault(); e.returnValue = ''; } }
  window.addEventListener('beforeunload', warn);
  window.addEventListener('online', function () { if (dirty) scheduleSave(0); });

  renderQuestion();
  tick();
  if (dirty) scheduleSave(500);
})();
