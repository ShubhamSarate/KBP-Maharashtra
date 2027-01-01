// Site content page: reads the QR code inside the uploaded picture (poster, screenshot …) and saves its
// contents, so students see only a clean square QR. Runs once after each upload.
(function () {
  var img = document.getElementById('qr-src'), msg = document.getElementById('qr-msg');
  if (!img) return;
  function read() {
    var found = null;
    [1600, 1000, 600].some(function (max) {
      var k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      var c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      var x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
      x.drawImage(img, 0, 0, c.width, c.height);
      found = window.jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
      return found;
    });
    if (!found) { msg.textContent = 'No QR code could be read in this picture. Upload a clearer picture of the QR.'; return; }
    if (!/^upi:\/\/pay\?/i.test(found.data)) { msg.textContent = 'This QR code is not a UPI payment QR.'; return; }
    fetch('/admin/content/qr/data', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: found.data }) })
      .then(function (r) { if (r.ok) location.replace('/admin/content?ok=' + encodeURIComponent('QR ready. Students now see only the QR code.') + '#qr'); else msg.textContent = 'The QR could not be saved. Refresh the page to try again.'; });
  }
  if (img.complete && img.naturalWidth) read(); else img.addEventListener('load', read);
})();
