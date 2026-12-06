// SahuAI bridge - runs on the hosted app page.
// The extension page itself cannot run the app (MV3 forbids inline handlers,
// and this app is built on them), so the app lives at its GitHub Pages URL and
// talks to the extension through this content script.
(function () {
  var PAGES = /^https:\/\/saksham6062\.github\.io\/SahuAI\//i;

  window.addEventListener('message', function (ev) {
    if (ev.source !== window) return;
    var d = ev.data;
    if (!d || d.__sahu !== 'req' || !d.id) return;
    if (!PAGES.test(location.href)) return;
    try {
      chrome.runtime.sendMessage({ type: d.type, payload: d.payload || {} }, function (r) {
        window.postMessage({ __sahu: 'res', id: d.id, result: r || { ok: false, error: 'no response' } }, '*');
      });
    } catch (e) {
      window.postMessage({ __sahu: 'res', id: d.id, result: { ok: false, error: String(e) } }, '*');
    }
  });

  // tell the page the bridge is here
  window.postMessage({ __sahu: 'hello' }, '*');
})();
