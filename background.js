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
        var tabId = tab.id;

        // Some engines (Orion on iOS is one) ignore the url on create and hand
        // back a blank tab. Set it explicitly, then confirm.
        async function currentUrl() {
          try { var t = await chrome.tabs.get(tabId); return t && (t.url || t.pendingUrl || ''); }
          catch (e) { return ''; }
        }
        var u = await currentUrl();
        var blank = !u || u === 'about:blank' || u.indexOf('Start Page') !== -1;
        if (blank && msg.url && msg.url !== 'about:blank') {
          await new Promise(function (r) { setTimeout(r, 250); });
          try { await chrome.tabs.update(tabId, { url: msg.url }); } catch (e) {}
        }

        var loaded = await waitForLoad(tabId, msg.timeout || 25000);
        var finalUrl = await currentUrl();

        // still blank? one more explicit navigation before giving up
        if ((!finalUrl || finalUrl === 'about:blank') && msg.url && msg.url !== 'about:blank') {
          try { await chrome.tabs.update(tabId, { url: msg.url }); } catch (e) {}
          await new Promise(function (r) { setTimeout(r, 1200); });
          finalUrl = await currentUrl();
        }

        respond({
          ok: true,
          tabId: tabId,
          loaded: loaded,
          url: finalUrl,
          blank: !finalUrl || finalUrl === 'about:blank'
        });
        return;
      }

      if (msg.type === 'sahu-tab-act') {
        var steps = (msg.payload && msg.payload.steps) || [];
        var res2 = await chrome.scripting.executeScript({
          target: { tabId: msg.tabId },
          args: [steps],
          func: async function (list) {
            var out = [];
            var q = function (sel) { try { return document.querySelector(sel); } catch (e) { return null; } };
            var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
            for (var i = 0; i < list.length; i++) {
              var st = list[i] || {};
              try {
                if (st.wait) { await sleep(Math.min(st.wait, 5000)); out.push({ step: i, ok: true, did: 'wait' }); continue; }
                if (st.click) {
                  var el = q(st.click);
                  if (!el) { out.push({ step: i, ok: false, error: 'not found: ' + st.click }); continue; }
                  el.scrollIntoView({ block: 'center' });
                  el.click();
                  out.push({ step: i, ok: true, did: 'click ' + st.click });
                  await sleep(150);
                  continue;
                }
                if (st.fill !== undefined && st.value !== undefined) {
                  var f = q(st.fill);
                  if (!f) { out.push({ step: i, ok: false, error: 'not found: ' + st.fill }); continue; }
                  f.focus();
                  if ('value' in f) f.value = st.value; else f.textContent = st.value;
                  f.dispatchEvent(new Event('input', { bubbles: true }));
                  f.dispatchEvent(new Event('change', { bubbles: true }));
                  out.push({ step: i, ok: true, did: 'fill ' + st.fill });
                  continue;
                }
                if (st.press) {
                  var t = document.activeElement || document.body;
                  t.dispatchEvent(new KeyboardEvent('keydown', { key: st.press, bubbles: true }));
                  t.dispatchEvent(new KeyboardEvent('keyup', { key: st.press, bubbles: true }));
                  if (st.press === 'Enter' && t.form && t.form.requestSubmit) { try { t.form.requestSubmit(); } catch (e) {} }
                  out.push({ step: i, ok: true, did: 'press ' + st.press });
                  continue;
                }
                if (st.submit) {
                  var frm = q(st.submit);
                  if (frm && frm.requestSubmit) { frm.requestSubmit(); out.push({ step: i, ok: true, did: 'submit ' + st.submit }); }
                  else out.push({ step: i, ok: false, error: 'no form: ' + st.submit });
                  continue;
                }
                if (st.scroll !== undefined) { window.scrollBy(0, st.scroll || 600); out.push({ step: i, ok: true, did: 'scroll' }); continue; }
                out.push({ step: i, ok: false, error: 'unknown step' });
              } catch (e) { out.push({ step: i, ok: false, error: String(e) }); }
            }
            await sleep(400);
            var body = document.body ? document.body.innerText : '';
            var links = [];
            var as = document.querySelectorAll('a[href]');
            for (var k = 0; k < as.length && links.length < 25; k++) {
              var a = as[k];
              var txt = (a.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 70);
              if (txt && a.href) links.push({ text: txt, url: a.href });
            }
            return { report: out, title: document.title, url: location.href, text: String(body || '').slice(0, 8000), links: links };
          }
        });
        respond({ ok: true, data: (res2 && res2[0] && res2[0].result) || null });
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
