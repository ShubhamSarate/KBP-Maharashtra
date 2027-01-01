// Copy-to-clipboard buttons: <button data-copy="text">
document.addEventListener('click', function (e) {
  var b = e.target.closest && e.target.closest('[data-copy]');
  if (!b) return;
  var text = b.getAttribute('data-copy'), label = b.textContent;
  function done() { b.textContent = 'Copied ✓'; setTimeout(function () { b.textContent = label; }, 2000); }
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, fallback);
  else fallback();
  function fallback() { // older Android browsers / http
    var t = document.createElement('textarea'); t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
    document.body.appendChild(t); t.select(); t.setSelectionRange(0, text.length);
    try { document.execCommand('copy'); done(); } catch (err) { prompt('Copy this UPI ID:', text); }
    document.body.removeChild(t);
  }
});

// Show / hide password
document.addEventListener('click', function (e) {
  var b = e.target.closest && e.target.closest('.pw-toggle');
  if (!b) return;
  var input = b.parentNode.querySelector('input');
  var show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  b.classList.toggle('on', show);
});

// File picker: show the chosen file name
document.addEventListener('change', function (e) {
  var input = e.target;
  if (!input.closest || !input.closest('.file-drop') || !input.files) return;
  var box = input.closest('.file-drop');
  var f = input.files[0];
  box.classList.toggle('has-file', !!f);
  var b = box.querySelector('.fd-txt b');
  if (b) b.textContent = f ? f.name : 'पेमेंट स्क्रीनशॉट जोडा';
  if (f && f.size > 5 * 1024 * 1024) { alert('फाइल 5 MB पेक्षा मोठी आहे. लहान स्क्रीनशॉट निवडा.'); input.value = ''; box.classList.remove('has-file'); }
});

// Word import review: remove a question before saving
document.addEventListener('click', function (e) {
  var b = e.target.closest && e.target.closest('[data-remove-q]');
  if (!b || !confirm('Remove this question?')) return;
  b.closest('.qedit').remove();
  var n = document.getElementById('qcount');
  if (n) n.textContent = document.querySelectorAll('.qedit').length;
});

// Dropdown menus: close when clicking elsewhere or pressing Escape
document.addEventListener('click', function (e) {
  document.querySelectorAll('details.menu[open]').forEach(function (d) { if (!d.contains(e.target)) d.open = false; });
});
document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape') document.querySelectorAll('details.menu[open]').forEach(function (d) { d.open = false; d.querySelector('summary').focus(); });
});

// Prevent double submit on slow mobile networks
document.addEventListener('submit', function (e) {
  var btn = e.target.querySelector('button:not([type=button])');
  if (btn && !e.defaultPrevented) setTimeout(function () { btn.disabled = true; btn.style.opacity = '.7'; }, 0);
});

// Live countdowns for upcoming papers: <b data-countdown="epochMs"></b>
(function () {
  var els = document.querySelectorAll('[data-countdown]');
  if (!els.length) return;
  function fmt(ms) {
    var s = Math.max(0, Math.floor(ms / 1000));
    var d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return d ? d + 'd ' + h + 'h' : h ? h + 'h ' + m + 'm' : m + 'm ' + String(x).padStart(2, '0') + 's';
  }
  function tick() {
    var reload = false;
    els.forEach(function (el) {
      var left = Number(el.getAttribute('data-countdown')) - Date.now();
      el.textContent = fmt(left);
      if (left <= 0 && left > -3000) reload = true;
    });
    if (reload) setTimeout(function () { location.reload(); }, 1500);
  }
  tick();
  setInterval(tick, 1000);
})();

// Install as an app. A website cannot open the installed app by itself, so after installing we say where it is.
(function () {
  var ask = null, boxes = document.querySelectorAll('[data-install]');
  var standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  var ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  function show(on) { boxes.forEach(function (b) { b.hidden = !on; }); }
  function message(title, text) {
    var d = document.createElement('div');
    d.className = 'install-done'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-modal', 'true');
    d.innerHTML = '<div><img src="/static/logo-96.png" alt="" width="72" height="72"><h3></h3><p></p><button type="button" class="btn btn-gold btn-block">ठीक आहे</button></div>';
    d.querySelector('h3').textContent = title; d.querySelector('p').textContent = text;
    d.querySelector('button').onclick = function () { d.remove(); };
    document.body.appendChild(d); d.querySelector('button').focus();
  }
  if (standalone) return;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); ask = e; show(true); });
  window.addEventListener('appinstalled', function () {
    ask = null; show(false);
    message('ॲप इन्स्टॉल झाले ✓', /android/i.test(navigator.userAgent)
      ? 'आता ब्राउझर बंद करा आणि होम स्क्रीनवरील "KBP Exam" आयकॉनवर टॅप करा.\nआयकॉन दिसण्यासाठी काही सेकंद लागू शकतात.'
      : 'आता "KBP Exam" आयकॉनवरून ॲप उघडा.');
  });
  if (ios) show(true);
  document.addEventListener('click', function (e) {
    if (!e.target.closest || !e.target.closest('[data-install-btn]')) return;
    if (ask) { ask.prompt(); ask.userChoice.then(function () { ask = null; show(false); }); }
    else if (ios) message('iPhone वर इन्स्टॉल करा', '1. Safari मध्ये Share बटण दाबा\n2. "Add to Home Screen" निवडा\n3. "Add" दाबा\nमग होम स्क्रीनवरील "KBP Exam" आयकॉन उघडा.');
  });
})();
