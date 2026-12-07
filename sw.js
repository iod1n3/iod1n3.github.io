/* Iodine hyperfile helper.
   1. Serves every unpacked version at ./__vfs/<version>/... from this browser's cache.
   2. Sends requests for GitHub-hosted files to the link combo the launcher tested,
      falling back to the second combo, then the original link.
   3. With Phase² on, outside requests are fetched by the Phase² device instead
      (through relay.js in the open version), then fall back to the above. */
'use strict';
importScripts('mirrors.js');
var BUILD = '8a9e738c0107';
var PREFIX = 'iodine-vfs-';
var CURRENT = PREFIX + BUILD + '-';
var CFG_CACHE = 'iodine-hf-cfg';
var full = null, cfg = null, relayClient = null, relayWait = {}, relayN = 0;

self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (names) {
    return Promise.all(names.map(function (n) {
      if (n.indexOf(PREFIX) === 0 && n.indexOf(CURRENT) !== 0) return caches.delete(n);
    }));
  }).then(function () { return self.clients.claim(); }));
});

/* per-link results from the full link test: "user/repo/path" -> base-36 bitmask of providers that answered */
function loadFull() {
  if (full) return Promise.resolve(full);
  return caches.open(CFG_CACHE).then(function (c) { return c.match('/__full__'); })
    .then(function (r) { return r ? r.json() : {}; }).catch(function () { return {}; })
    .then(function (j) { full = j || {}; return full; });
}
function loadCfg() {
  if (cfg) return Promise.resolve(cfg);
  return caches.open(CFG_CACHE).then(function (c) { return c.match('/__cfg__'); })
    .then(function (r) { return r ? r.json() : {}; }).catch(function () { return {}; })
    .then(function (j) { cfg = j || {}; return cfg; });
}
self.addEventListener('message', function (e) {
  var d = e.data || {};
  if (d.hf === 'full') {
    loadFull().then(function (f) {
      Object.assign(f, d.m || {});
      return caches.open(CFG_CACHE).then(function (c) { return c.put('/__full__', new Response(JSON.stringify(f), { headers: { 'Content-Type': 'application/json' } })); });
    });
  } else if (d.hf === 'cfg') {
    cfg = d.cfg || {};
    caches.open(CFG_CACHE).then(function (c) { return c.put('/__cfg__', new Response(JSON.stringify(cfg), { headers: { 'Content-Type': 'application/json' } })); });
  } else if (d.hf === 'relay-ready') {
    relayClient = e.source && e.source.id;
  } else if (d.hf === 'relay-gone') {
    if (e.source && e.source.id === relayClient) relayClient = null;
  } else if (d.hf === 'relay-res') {
    var w = relayWait[d.id]; if (!w) return;
    delete relayWait[d.id];
    w(d.ok ? new Response(d.body, { status: d.status, headers: { 'Content-Type': d.type || 'application/octet-stream' } }) : null);
  }
});

self.addEventListener('fetch', function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  var scope = new URL(self.registration.scope).pathname;
  if (url.origin === self.location.origin) {
    if (url.pathname.indexOf(scope + '__vfs/') !== 0) return;
    e.respondWith(serve(e.request, url, scope));
    return;
  }
  if (!/^https:$/.test(url.protocol)) return;
  // AI model files (hundreds of MB) go straight to the network; re-fetching them here broke the download.
  if (/(^|\.)(huggingface\.co|hf\.co|hf-mirror\.com)$/.test(url.hostname)) return;
  // ads go straight to Google
  if (/(^|\.)(googlesyndication\.com|doubleclick\.net|googleadservices\.com|google\.com|gstatic\.com|googletagservices\.com|adtrafficquality\.google|fundingchoicesmessages\.google\.com|googleapis\.com)$/.test(url.hostname)) return;
  var ver = verOf(e.request.referrer, scope);
  if (ver) { e.respondWith(outside(e, ver)); return; }
  if (!e.clientId) return;
  e.respondWith(self.clients.get(e.clientId).then(function (cl) {
    var v = cl && verOf(cl.url, scope);
    return v ? outside(e, v) : fetch(e.request).catch(function (err) { return fromStash(e.request).catch(function () { throw err; }); });
  }));
});

/* games kept by Phase⁴ (same site, shared cache): served when the network fails */
function stashKey(url) { var f = HFMirrors.parseGh(url); return f ? 'https://stash.iodine/' + f.u + '/' + f.r + '/' + f.p : url; }
function fromStash(req) {
  return caches.open('iodine-stash').then(function (c) { return c.match(stashKey(req.url)); })
    .then(function (r) { if (r) return r; throw new Error('not stashed'); });
}
function verOf(ref, scope) {
  if (!ref) return null;
  var i = ref.indexOf(scope + '__vfs/');
  if (i < 0) return null;
  return ref.slice(i + scope.length + 6).split('/')[0] || null;
}

/* ---------- outside links: relay, tested combos, original, image mirrors ---------- */
function tryFetch(u, req) {
  var init = { mode: req.mode === 'navigate' ? 'cors' : req.mode, credentials: 'omit', redirect: 'follow' };
  if (init.mode === 'same-origin') init.mode = 'cors';
  return fetch(u, init).then(function (r) {
    if (r.type !== 'opaque' && !r.ok) throw new Error(r.status);
    return r;
  });
}
function chain(list) {
  return list.reduce(function (p, f) { return p.catch(f); }, Promise.reject());
}
function outside(e, ver) {
  var req = e.request, url = req.url;
  return Promise.all([loadCfg(), loadFull()]).then(function (both) {
    var c = both[0], fm = both[1];
    var steps = [];
    if (c.relay && relayClient) steps.push(function () { return viaRelay(url).then(function (r) { if (!r) throw 0; return r; }); });
    var f = HFMirrors.parseGh(url);
    var combos = (c.combos && c.combos[ver]) || [];
    /* the full test knows which providers answered for this exact link: those first, in the
       tested order, then any other provider that answered; providers that failed it are skipped */
    var mk = f && fm[f.u + '/' + f.r + '/' + f.p];
    if (mk !== undefined) {
      var bits = parseInt(mk, 36) || 0;
      if (bits) {
        var on = function (k) { return (bits >> k) & 1; };
        var extra = []; for (var k = 0; k < HFMirrors.count; k++) if (on(k) && combos.indexOf(k) < 0) extra.push(k);
        combos = combos.filter(on).concat(extra);
      }
    }
    var needType = req.destination === 'script' || req.destination === 'style' || req.destination === 'worker';
    if (f) combos.forEach(function (k) {
      if (needType && !HFMirrors.GH[k % HFMirrors.count].typed) return;
      steps.push(function () { return tryFetch(HFMirrors.ghUrl(k, f), req); });
    });
    steps.push(function () { return tryFetch(url, req); });
    if (req.destination === 'image') HFMirrors.imgUrls(url).forEach(function (u) { steps.push(function () { return tryFetch(u, req); }); });
    if (f && !needType) steps.push(function () { return tryFetch(HFMirrors.ARCHIVE.replace('{url}', url), req); });
    return chain(steps);
  }).catch(function () { return fetch(req); }).catch(function (err) { return fromStash(req).catch(function () { throw err; }); });
}

/* ask the page that holds the Phase² connection to fetch it through the other device */
function viaRelay(url) {
  return self.clients.get(relayClient).then(function (cl) {
    if (!cl) { relayClient = null; return null; }
    var id = ++relayN;
    return new Promise(function (res) {
      relayWait[id] = res;
      cl.postMessage({ hf: 'relay-req', id: id, url: url });
      setTimeout(function () { if (relayWait[id]) { delete relayWait[id]; res(null); } }, 25000);
    });
  });
}

/* ---------- unpacked versions ---------- */
function currentCaches() {
  return caches.keys().then(function (names) {
    return names.filter(function (n) { return n.indexOf(CURRENT) === 0; }).reverse();
  });
}
function lookup(key) {
  return currentCaches().then(function (names) {
    return (function next(i) {
      if (i >= names.length) return undefined;
      return caches.open(names[i]).then(function (c) { return c.match(key); })
        .then(function (r) { return r || next(i + 1); });
    })(0);
  });
}
/* every version page gets relay.js so Phase² can connect from inside it */
function inject(res, scope, top) {
  return res.text().then(function (html) {
    var tag = '<script src="' + scope + 'relay.js"></script>';
    // AdSense on every version's own page (not inside game frames)
    if (top && html.indexOf('ca-pub-5531735611727052') < 0) tag += '<script async data-ad-frequency-hint="600s" src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-5531735611727052" crossorigin="anonymous"></script>';
    html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, function (m) { return m + tag; }) : tag + html;
    var h = new Headers(res.headers); h.delete('Content-Length');
    return new Response(html, { status: res.status, headers: h });
  });
}
function serve(req, url, scope) {
  var key = url.origin + url.pathname;
  return lookup(key).then(function (res) {
    if (!res && /\/$/.test(url.pathname)) return lookup(key + 'index.html');
    return res;
  }).then(function (res) {
    if (!res) {
      if (req.mode === 'navigate') {
        var ver = url.pathname.slice((scope + '__vfs/').length).split('/')[0];
        return Response.redirect(scope + '?open=' + encodeURIComponent(ver) + '&b=' + BUILD, 302);  // &b= skips a stale cached launcher
      }
      return new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain' } });
    }
    if (req.mode === 'navigate' && /text\/html/.test(res.headers.get('Content-Type') || '')) return inject(res, scope, req.destination === 'document');
    var range = req.headers.get('range');
    if (!range) return res;
    return res.blob().then(function (blob) {
      var m = /bytes=(\d*)-(\d*)/.exec(range), size = blob.size;
      var start = m && m[1] ? +m[1] : 0, end = m && m[2] ? Math.min(+m[2], size - 1) : size - 1;
      if (m && !m[1] && m[2]) { start = Math.max(0, size - +m[2]); end = size - 1; }
      if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
      var h = new Headers(res.headers);
      h.set('Content-Range', 'bytes ' + start + '-' + end + '/' + size);
      h.set('Content-Length', String(end - start + 1));
      h.set('Accept-Ranges', 'bytes');
      return new Response(blob.slice(start, end + 1), { status: 206, statusText: 'Partial Content', headers: h });
    });
  }).catch(function () {
    return new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain' } });
  });
}
