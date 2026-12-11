/**
 * SahuAI proxy — a Cloudflare Worker that fetches any URL and returns it with
 * CORS headers, so the app can read pages that block browsers and free proxies.
 *
 * Deploy (dashboard):
 *   1. dash.cloudflare.com → Workers & Pages → Create → Worker
 *   2. paste this whole file, Deploy
 *   3. copy the URL: https://<name>.<you>.workers.dev
 *   4. in the app: sahuSetProxy('https://<name>.<you>.workers.dev')
 *
 * Deploy (wrangler):
 *   npm i -g wrangler && wrangler login
 *   wrangler deploy sahu-proxy-worker.js --name sahu-proxy
 *
 * Use:
 *   GET  /?url=https://example.com          → the page, CORS-open
 *   POST /?url=https://site/form  (body)    → forwards the POST
 *   GET  /?url=...&raw=1                    → no rewriting, exact bytes
 */

const UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Mobile Safari/537.36';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
  'access-control-allow-headers': '*',
  'access-control-max-age': '86400'
};

export default {
  async fetch(request) {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS });
    }

    const target = url.searchParams.get('url');
    if (!target) {
      return new Response(
        'SahuAI proxy\n\nusage: ?url=<https://target>  (POST bodies are forwarded)\n',
        { status: 400, headers: { ...CORS, 'content-type': 'text/plain; charset=utf-8' } }
      );
    }

    let dest;
    try { dest = new URL(target); } catch (e) {
      return new Response('bad url: ' + target, { status: 400, headers: CORS });
    }
    if (dest.protocol !== 'http:' && dest.protocol !== 'https:') {
      return new Response('only http(s)', { status: 400, headers: CORS });
    }

    const headers = new Headers();
    headers.set('user-agent', UA);
    headers.set('accept', request.headers.get('accept') || 'text/html,application/xhtml+xml,*/*');
    headers.set('accept-language', request.headers.get('accept-language') || 'en-IN,en;q=0.9');
    const ct = request.headers.get('content-type');
    if (ct) headers.set('content-type', ct);

    let body = null;
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      body = await request.arrayBuffer();
    }

    let upstream;
    try {
      upstream = await fetch(dest.toString(), {
        method: request.method,
        headers,
        body,
        redirect: 'follow'
      });
    } catch (e) {
      return new Response('upstream fetch failed: ' + (e && e.message || e),
        { status: 502, headers: { ...CORS, 'content-type': 'text/plain' } });
    }

    const out = new Headers(upstream.headers);
    // let the browser read it
    for (const [k, v] of Object.entries(CORS)) out.set(k, v);
    // strip what would stop us embedding or reading
    out.delete('content-security-policy');
    out.delete('content-security-policy-report-only');
    out.delete('x-frame-options');
    out.delete('content-encoding');
    out.delete('content-length');
    out.set('cache-control', 'no-store');

    return new Response(upstream.body, { status: upstream.status, headers: out });
  }
};
