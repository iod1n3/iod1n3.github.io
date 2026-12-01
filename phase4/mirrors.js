/* Mirror list shared by the launcher (link tests) and sw.js (request rewriting).
   Every host here was checked serving a real file from one of the game repos.
   No githack. "typed" mirrors send the right Content-Type, so scripts and styles
   can load from them; the rest are only used for images, media and fetch(). */
(function (g) {
  'use strict';
  var GH = [
    { id: 'jsdelivr',      t: 'https://cdn.jsdelivr.net/gh/{u}/{r}@{ref}/{p}', typed: 1 },
    { id: 'fastly',        t: 'https://fastly.jsdelivr.net/gh/{u}/{r}@{ref}/{p}', typed: 1 },
    { id: 'gcore',         t: 'https://gcore.jsdelivr.net/gh/{u}/{r}@{ref}/{p}', typed: 1 },
    { id: 'testingcf',     t: 'https://testingcf.jsdelivr.net/gh/{u}/{r}@{ref}/{p}', typed: 1 },
    { id: 'quantil',       t: 'https://quantil.jsdelivr.net/gh/{u}/{r}@{ref}/{p}', typed: 1 },
    { id: 'originfastly',  t: 'https://originfastly.jsdelivr.net/gh/{u}/{r}@{ref}/{p}', typed: 1 },
    { id: 'statically',    t: 'https://cdn.statically.io/gh/{u}/{r}/{ref}/{p}', typed: 1 },
    { id: 'onmicrosoft',   t: 'https://jsd.onmicrosoft.cn/gh/{u}/{r}@{ref}/{p}', typed: 1 },
    { id: 'bunny',         t: 'https://jsdelivr.b-cdn.net/gh/{u}/{r}@{ref}/{p}', typed: 1 },
    { id: 'jsd5210521',    t: 'https://jsdelivr.5210521.xyz/gh/{u}/{r}@{ref}/{p}', typed: 1 },
    { id: 'raw',           t: 'https://raw.githubusercontent.com/{u}/{r}/{ref}/{p}', typed: 0 },
    { id: 'github',        t: 'https://github.com/{u}/{r}/raw/{ref}/{p}', typed: 0 },
    { id: 'ghproxy',       t: 'https://ghproxy.net/https://raw.githubusercontent.com/{u}/{r}/{ref}/{p}', typed: 0 },
    { id: 'gh-proxy',      t: 'https://gh-proxy.com/https://raw.githubusercontent.com/{u}/{r}/{ref}/{p}', typed: 0 },
    { id: 'ghfast',        t: 'https://ghfast.top/https://raw.githubusercontent.com/{u}/{r}/{ref}/{p}', typed: 0 }
  ];
  /* image-only mirrors for any image URL */
  var IMG = [
    'https://images.weserv.nl/?url={e}',
    'https://wsrv.nl/?url={e}',
    'https://i0.wp.com/{h}',
    'https://i1.wp.com/{h}',
    'https://i2.wp.com/{h}'
  ];
  var ARCHIVE = 'https://web.archive.org/web/2025id_/{url}';

  /* https URL of a GitHub-hosted file -> {u, r, ref, p}, or null */
  function parseGh(url) {
    var m;
    if ((m = /^https:\/\/[a-z0-9.-]*jsdelivr\.(?:net|b-cdn\.net)\/gh\/([^/]+)\/([^/@]+)(?:@([^/]+))?\/(.+)$/i.exec(url)) ||
        (m = /^https:\/\/(?:jsd\.onmicrosoft\.cn|jsdelivr\.5210521\.xyz)\/gh\/([^/]+)\/([^/@]+)(?:@([^/]+))?\/(.+)$/i.exec(url)))
      return { u: m[1], r: m[2], ref: m[3] || 'HEAD', p: m[4] };
    if ((m = /^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/i.exec(url)) ||
        (m = /^https:\/\/cdn\.statically\.io\/gh\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/i.exec(url)) ||
        (m = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/raw\/([^/]+)\/(.+)$/i.exec(url)))
      return { u: m[1], r: m[2], ref: m[3], p: m[4] };
    if ((m = /^https:\/\/(?:ghproxy\.net|gh-proxy\.com|ghfast\.top)\/(https:\/\/.+)$/i.exec(url))) return parseGh(m[1]);
    return null;
  }
  function ghUrl(k, f) {
    var mi = GH[((k % GH.length) + GH.length) % GH.length];
    var ref = f.ref;
    /* jsDelivr names the default branch by leaving the ref out */
    var t = mi.t;
    if (ref === 'HEAD' && /@\{ref\}/.test(t)) t = t.replace('@{ref}', '');
    return t.replace('{u}', f.u).replace('{r}', f.r).replace('{ref}', ref).replace('{p}', f.p);
  }
  function imgUrls(url) {
    var h = url.replace(/^https?:\/\//, '');
    return IMG.map(function (t) { return t.replace('{e}', encodeURIComponent(url)).replace('{h}', h); });
  }
  g.HFMirrors = { GH: GH, IMG: IMG, ARCHIVE: ARCHIVE, parseGh: parseGh, ghUrl: ghUrl, imgUrls: imgUrls, count: GH.length };
})(typeof self !== 'undefined' ? self : this);
