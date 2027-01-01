// Password rules. One file used by both sides: the browser shows the live checklist, and the server
// checks again (the server's check is the one that counts).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KBPPassword = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var WORDS = ['password', 'pass', 'passwd', 'police', 'polis', 'bharti', 'policebharti', 'kbp', 'kbpmaharashtra', 'maharashtra', 'mumbai', 'pune', 'india', 'bharat', 'admin',
    'student', 'login', 'welcome', 'qwerty', 'qwertyuiop', 'asdfgh', 'asdfghjkl', 'zxcvbn', 'abc', 'abcd', 'test', 'demo', 'user', 'exam', 'iloveyou', 'jaimaharashtra', 'jaihind', 'ganpati', 'shivaji', 'sachin', 'krishna', 'letmein'];
  var letters = function (s) { return s.toLowerCase().replace(/[^\p{L}\p{M}]/gu, ''); };

  function easy(pw) {
    var s = pw.toLowerCase();
    if (WORDS.indexOf(letters(s.replace(/@/g, 'a').replace(/\$/g, 's').replace(/0/g, 'o'))) >= 0 || WORDS.indexOf(letters(s)) >= 0) return true; // police123, p@ssw0rd1
    if (new Set(s).size < 5) return true;                                     // aaaa1111
    for (var i = 0, up = 1, down = 1; i < s.length - 1; i++) {                // 123456, abcdef, 987654
      var d = s.charCodeAt(i + 1) - s.charCodeAt(i);
      up = d === 1 ? up + 1 : 1; down = d === -1 ? down + 1 : 1;
      if (up >= 6 || down >= 6) return true;
    }
    return false;
  }

  function personal(pw, who) {
    var s = pw.toLowerCase(), mobile = String(who.mobile || ''), mail = String(who.email || '').toLowerCase().split('@')[0];
    var parts = String(who.name || '').toLowerCase().split(/\s+/).concat(mail, mail.split(/[._\-+\d]+/)).filter(function (x) { return x.length >= 4; });
    return (mobile.length >= 6 && s.indexOf(mobile) >= 0) || parts.some(function (x) { return s.indexOf(x) >= 0; });
  }

  /** who = { name, email, mobile }; min = 8 for students, 10 for admins. Returns each rule and whether it is met. */
  function check(pw, who, min) {
    pw = String(pw || ''); who = who || {}; min = min || 8;
    return [
      { id: 'len', ok: pw.length >= min, mr: 'किमान ' + min + ' अक्षरे', en: 'at least ' + min + ' characters' },
      { id: 'letter', ok: /\p{L}/u.test(pw), mr: 'किमान एक अक्षर (a-z)', en: 'at least one letter' },
      { id: 'digit', ok: /\p{Nd}/u.test(pw), mr: 'किमान एक अंक (0-9)', en: 'at least one number' },
      { id: 'easy', ok: pw.length > 0 && !easy(pw), mr: 'सोपा पासवर्ड नको (उदा. police123)', en: 'not an easy password such as police123' },
      { id: 'personal', ok: pw.length > 0 && !personal(pw, who), mr: 'तुमचे नाव, ईमेल किंवा मोबाईल नंबर नको', en: 'without the name, email or mobile number' },
    ];
  }

  /** '' when the password is fine, otherwise one message for the person. */
  function problem(pw, who, min, lang) {
    if (String(pw || '').length > 100) return lang === 'en' ? 'Password is too long (maximum 100 characters)' : 'पासवर्ड जास्तीत जास्त 100 अक्षरांचा असावा';
    var bad = check(pw, who, min).filter(function (r) { return !r.ok; });
    if (!bad.length) return '';
    return (lang === 'en' ? 'Password needs: ' : 'पासवर्ड असा हवा: ') + bad.map(function (r) { return lang === 'en' ? r.en : r.mr; }).join(', ');
  }

  // 1 weak, 2 good, 3 strong. Only for the coloured bar.
  function strength(pw, who, min) {
    if (check(pw, who, min).some(function (r) { return !r.ok; })) return 1;
    return pw.length >= 12 || (pw.length >= 10 && /[^\p{L}\p{Nd}]/u.test(pw)) ? 3 : 2;
  }
  return { check: check, problem: problem, strength: strength };
});
