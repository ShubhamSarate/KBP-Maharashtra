// Live password checklist for forms that contain [data-password-rules].
document.querySelectorAll('form').forEach(function (form) {
  var box = form.querySelector('[data-password-rules]');
  if (!box) return;
  var pw = form.elements.password, again = form.elements.password2, note = form.querySelector('.pw-match');
  var min = Number(box.getAttribute('data-min')) || 8, bar = box.querySelector('.pw-bar'), word = box.querySelector('.pw-word');
  var val = function (n) { return form.elements[n] ? form.elements[n].value : box.getAttribute('data-' + n) || ''; };
  function update() {
    var who = { name: val('name'), email: val('email'), mobile: val('mobile') }, rules = KBPPassword.check(pw.value, who, min);
    rules.forEach(function (r) { var li = box.querySelector('[data-rule="' + r.id + '"]'); li.className = !pw.value ? '' : r.ok ? 'ok' : 'bad'; });
    var s = pw.value ? KBPPassword.strength(pw.value, who, min) : 0;
    bar.className = 'pw-bar s' + s; word.textContent = ['', 'कमकुवत', 'चांगला', 'मजबूत'][s];
    pw.setCustomValidity(pw.value ? KBPPassword.problem(pw.value, who, min) : '');
    var same = again.value === pw.value;
    again.setCustomValidity(again.value && !same ? 'दोन्ही पासवर्ड सारखे नाहीत' : '');
    note.textContent = !again.value ? '' : same ? 'दोन्ही पासवर्ड सारखे आहेत' : 'दोन्ही पासवर्ड सारखे नाहीत';
    note.className = 'pw-match ' + (same ? 'ok' : 'bad');
  }
  form.addEventListener('input', update);
  update();
});
