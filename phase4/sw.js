/* Phase⁴ offline helper.
   1. Keeps Phase⁴ itself (this folder) so it opens with no network.
   2. Every game file fetched through Phase⁴ is kept in the "iodine-stash" cache.
      GitHub-hosted files are tried on several mirrors; when every mirror fails,
      the stashed copy is served. Stashed files are keyed by user/repo/path, so a
      file stashed from one mirror is found when another mirror is asked for. */
'use strict';
importScripts('mirrors.js');
var SHELL = 'iodine-p4-shell-4', STASH = 'iodine-stash';
var FILES = ['./', 'index.html', 'mirrors.js', 'qr.js', 'jsqr.js'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(SHELL).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (n) {
    return Promise.all(n.filter(function (x) { return x.indexOf('iodine-p4-shell-') === 0 && x !== SHELL; }).map(function (x) { return caches.delete(x); }));
  }).then(function () { return self.clients.claim(); }));
});

function key(url) {
  var f = HFMirrors.parseGh(url);
  return f ? 'https://stash.iodine/' + f.u + '/' + f.r + '/' + f.p : url;
}
function fromStash(url) {
  return caches.open(STASH).then(function (c) { return c.match(key(url)); });
}
function keep(url, res) {
  if (!res || (res.type !== 'opaque' && !res.ok)) return;
  if (/\/freebuisness\/covers[@/]/.test(url)) return;   // catalogue thumbnails: Stash keeps the ones it needs itself
  var copy = res.clone();
  caches.open(STASH).then(function (c) { return c.put(key(url), copy); }).catch(function () {});
}
function tryFetch(u, req) {
  var ctl = new AbortController(), t = setTimeout(function () { ctl.abort(); }, 8000);
  return fetch(u, { mode: req.mode === 'navigate' ? 'cors' : (req.mode === 'same-origin' ? 'cors' : req.mode), credentials: 'omit', redirect: 'follow', signal: ctl.signal })
    .then(function (r) {
      clearTimeout(t);
      /* 404/410: the file does not exist anywhere, so no other mirror is tried */
      if (r.status === 404 || r.status === 410) { var e = new Error(r.status); e.final = r; throw e; }
      if (r.type !== 'opaque' && !r.ok) throw new Error(r.status);
      return r;
    },
          function (e) { clearTimeout(t); throw e; });
}
/* order: the asked-for link, then the other mirrors (typed ones only for scripts and styles) */
function mirrorsFor(url, req) {
  var f = HFMirrors.parseGh(url), list = [url];
  if (!f) return list;
  var needType = req.destination === 'script' || req.destination === 'style' || req.destination === 'worker';
  for (var k = 0; k < HFMirrors.count && list.length < 6; k++) {
    if (needType && !HFMirrors.GH[k].typed) continue;
    var u = HFMirrors.ghUrl(k, f);
    if (list.indexOf(u) < 0) list.push(u);
  }
  return list;
}
function outside(req) {
  var url = req.url;
  /* stash first when the browser says it is offline */
  var first = navigator.onLine === false ? fromStash(url) : Promise.resolve(null);
  return first.then(function (hit) {
    if (hit) return hit;
    return mirrorsFor(url, req).reduce(function (p, u) { return p.catch(function (e) { if (e && e.final) throw e; return tryFetch(u, req); }); }, Promise.reject())
      .then(function (r) { keep(url, r); return r; })
      .catch(function (e) { return fromStash(url).then(function (s) { return s || (e && e.final) || Response.error(); }); });
  });
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin === self.location.origin) {
    if (url.pathname.indexOf(new URL(self.registration.scope).pathname) !== 0) return;
    /* Phase⁴'s own files: network first so updates arrive, the kept copy when offline */
    e.respondWith(fetch(req).then(function (r) {
      if (r.ok) { var c = r.clone(); caches.open(SHELL).then(function (x) { x.put(req, c); }); }
      return r;
    }).catch(function () { return caches.match(req, { ignoreSearch: true }).then(function (r) { return r || caches.match('index.html'); }); }));
    return;
  }
  if (!/^https:$/.test(url.protocol)) return;
  if (/(^|\.)(youtube\.com|googlevideo\.com|googlesyndication\.com|doubleclick\.net|googleadservices\.com|google\.com|gstatic\.com|googletagservices\.com|adtrafficquality\.google|fundingchoicesmessages\.google\.com|googleapis\.com)$/.test(url.hostname)) return;
  e.respondWith(outside(req));
});
