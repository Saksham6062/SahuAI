// SahuAI - Manthan Agent  (extension service worker)
// Two jobs:
//   1. toolbar icon -> open the app in a tab
//   2. let the app drive a REAL browser tab: open a URL, read the rendered
//      page, and capture a true screenshot (logged-in pages included)

// The app is hosted (GitHub Pages): an extension PAGE cannot run it, because
// MV3 forbids the inline onclick handlers the whole app is built on. The
// toolbar therefore opens the hosted app, and content.js bridges it here.
var APP_URL = 'https://saksham6062.github.io/SahuAI/index.html';

chrome.action.onClicked.addListener(function () {
  chrome.tabs.create({ url: APP_URL });
});

function waitForLoad(tabId, timeout) {
  return new Promise(function (resolve) {
    var done = false;
    var timer = setTimeout(function () {
      if (done) return;
      done = true;
      chrome.tabs.onUpdated.removeListener(listener);
      resolve(false);
    }, timeout || 25000);
    function listener(id, info) {
      if (id !== tabId || info.status !== 'complete') return;
      if (done) return;
      done = true;
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(listener);
      resolve(true);
    }
    chrome.tabs.onUpdated.addListener(listener);
  });
}

// runs INSIDE the page - must be self-contained (it is serialised)
function extractPage() {
  try {
    var body = document.body ? document.body.innerText : '';
    var links = [];
    var as = document.querySelectorAll('a[href]');
    for (var i = 0; i < as.length && links.length < 40; i++) {
      var a = as[i];
      var t = (a.innerText || a.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80);
      if (!t || !a.href) continue;
      links.push({ text: t, url: a.href });
    }
    return {
      title: document.title || '',
      url: location.href,
      text: String(body || '').replace(/\n{3,}/g, '\n\n').slice(0, 20000),
      links: links
    };
  } catch (e) { return { title: '', url: '', text: '', links: [] }; }
}

chrome.runtime.onMessage.addListener(function (msg, sender, respond) {
  (async function () {
    try {
      if (!msg || !msg.type) { respond({ ok: false, error: 'no type' }); return; }

      if (msg.type === 'sahu-tab-open') {
        var tab = await chrome.tabs.create({ url: msg.url, active: msg.active !== false });
        var loaded = await waitForLoad(tab.id, msg.timeout || 25000);
        respond({ ok: true, tabId: tab.id, loaded: loaded });
        return;
      }

      if (msg.type === 'sahu-tab-read') {
        var res = await chrome.scripting.executeScript({ target: { tabId: msg.tabId }, func: extractPage });
        respond({ ok: true, data: (res && res[0] && res[0].result) || null });
        return;
      }

      if (msg.type === 'sahu-tab-shot') {
        if (msg.tabId) {
          await chrome.tabs.update(msg.tabId, { active: true });
          await new Promise(function (r) { setTimeout(r, 700); });
        }
        var dataUrl = await chrome.tabs.captureVisibleTab(null, { format: 'png' });
        respond({ ok: true, dataUrl: dataUrl });
        return;
      }

      if (msg.type === 'sahu-ping') { respond({ ok: true, version: chrome.runtime.getManifest().version }); return; }

      respond({ ok: false, error: 'unknown type ' + msg.type });
    } catch (e) {
      respond({ ok: false, error: String((e && e.message) || e) });
    }
  })();
  return true;   // keep the channel open for the async reply
});
