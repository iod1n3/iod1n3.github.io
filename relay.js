/* Phase² on the main device. Injected into every version page by sw.js.
   When Phase² is on (launcher → P), this page pairs with the Phase² device by its
   code, opens a direct connection to it, and from then on the helper asks this page
   to fetch outside links through that device instead of this network. */
(function () {
  'use strict';
  if (window.top !== window || !navigator.serviceWorker) return;
  var conf; try { conf = JSON.parse(localStorage.getItem('hf-relay') || '{}'); } catch (e) { conf = {}; }
  if (!conf.on || !conf.code) return;

  var WSS = ['wss://psyjjxhdzsyennuphdra.supabase.co/realtime/v1/websocket?apikey=sb_publishable_-D9TTFk71zrHJFnTavt0yQ_FN4uQRMI&vsn=1.0.0',
    'wss://znvvskotwgnsywpgvefe.supabase.co/realtime/v1/websocket?apikey=sb_publishable_DhEFNNLrKWRFggPmgcomvQ_mCaHQWTT&vsn=1.0.0'], srv = 0;
  var ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }, { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: ['turn:staticauth.openrelay.metered.ca:80', 'turn:staticauth.openrelay.metered.ca:443'], username: 'openrelayproject', credential: 'openrelayproject' }];
  var room = 'iodine-relay-' + String(conf.code).toLowerCase();
  var pc = null, dc = null, sig, served = 0, pending = {}, att = '', started = 0, early = [];

  /* status pill */
  var pill = document.createElement('div');
  pill.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:2147483647;font:600 12px system-ui,sans-serif;color:#cfe6ff;background:rgba(5,12,24,.82);border:1.5px solid #a8d4f5;border-radius:99px;padding:5px 12px;pointer-events:none';
  /* kept off the boot screen; it appears once the page's own intro is gone */
  function status(t) {
    pill.textContent = 'Phase² · ' + t;
    if (pill.isConnected || !document.body) return;
    if (document.getElementById('boot')) { clearTimeout(status.w); status.w = setTimeout(function () { status(pill.textContent.slice(9)); }, 500); return; }
    document.body.appendChild(pill);
  }
  document.addEventListener('DOMContentLoaded', function () { status('looking for ' + conf.code); });

  /* signalling over Supabase realtime broadcast */
  function Sig(onReady, onMsg) {
    var ws, ref = 0, hb, topic = 'realtime:' + room, ready = false, q = [];
    function raw(m) { try { ws.send(JSON.stringify(m)); } catch (e) {} }
    function open() {
      ws = new WebSocket(WSS[srv]);
      ws.onopen = function () {
        raw({ topic: topic, event: 'phx_join', payload: { config: { broadcast: { self: false, ack: false }, presence: { key: '' }, private: false } }, ref: String(++ref), join_ref: '1' });
        hb = setInterval(function () { raw({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(++ref) }); }, 25000);
      };
      ws.onmessage = function (e) {
        var m; try { m = JSON.parse(e.data); } catch (x) { return; }
        if (m.topic !== topic) return;
        if (m.event === 'phx_reply' && !ready && m.payload && m.payload.status === 'ok') { ready = true; q.splice(0).forEach(raw); onReady(); }
        else if (m.event === 'broadcast' && m.payload) onMsg(m.payload.event, m.payload.payload || {});
      };
      ws.onclose = function () { clearInterval(hb); if (!ready) srv = (srv + 1) % WSS.length; ready = false; setTimeout(open, 3000); };
    }
    open();
    return { send: function (ev, p) { var f = { topic: topic, event: 'broadcast', payload: { type: 'broadcast', event: ev, payload: p || {} }, ref: String(++ref), join_ref: '1' }; if (ready) raw(f); else q.push(f); } };
  }

  function connect() {
    if (pc) { try { pc.close(); } catch (e) {} }
    att = String(Date.now()); started = Date.now(); early = [];
    var mine = pc = new RTCPeerConnection({ iceServers: ICE }), n = att;
    pc.onconnectionstatechange = function () { if (pc === mine && pc.connectionState === 'failed') { status('could not connect, retrying'); started = 0; setTimeout(function () { sig.send('need'); }, 1500); } };
    dc = pc.createDataChannel('relay', { ordered: true });
    dc.binaryType = 'arraybuffer';
    dc.onopen = function () { status('connected'); post({ hf: 'relay-ready' }); };
    dc.onclose = function () { status('lost, retrying'); post({ hf: 'relay-gone' }); failAll(); setTimeout(function () { sig.send('need'); }, 2000); };
    dc.onmessage = onData;
    pc.onicecandidate = function (e) { if (e.candidate) sig.send('ice', { from: 'main', n: n, c: e.candidate.toJSON() }); };
    pc.createOffer().then(function (o) { return pc.setLocalDescription(o); })
      .then(function () { sig.send('offer', { sdp: pc.localDescription.sdp, n: n }); status('connecting'); });
  }
  sig = Sig(function () { sig.send('need'); }, function (ev, p) {
    /* one attempt at a time: a second "here" while an attempt is under way would undo it */
    if (ev === 'here' && !(dc && dc.readyState === 'open') && Date.now() - started > 12000) connect();
    else if (ev === 'answer' && pc && (p.n === att || p.n === undefined) && pc.signalingState === 'have-local-offer')
      pc.setRemoteDescription({ type: 'answer', sdp: p.sdp }).then(function () { early.splice(0).forEach(function (c) { pc.addIceCandidate(c).catch(function () {}); }); }, function () {});
    else if (ev === 'ice' && p.from === 'phase2' && pc && (p.n === att || p.n === undefined)) {
      if (pc.remoteDescription) pc.addIceCandidate(p.c).catch(function () {}); else early.push(p.c);
    }
  });

  function post(m) { var c = navigator.serviceWorker.controller; if (c) c.postMessage(m); }

  /* replies come back as a JSON header, then binary chunks tagged with the request id */
  function onData(e) {
    if (typeof e.data === 'string') {
      var h; try { h = JSON.parse(e.data); } catch (x) { return; }
      var w = pending[h.id]; if (!w) return;
      if (!h.ok) { delete pending[h.id]; post({ hf: 'relay-res', id: h.id, ok: false }); return; }
      w.h = h; w.buf = new Uint8Array(h.len); w.at = 0;
      if (!h.len) finish(h.id);
      return;
    }
    var dv = new DataView(e.data), id = dv.getUint32(0), w2 = pending[id];
    if (!w2 || !w2.buf) return;
    var chunk = new Uint8Array(e.data, 4);
    w2.buf.set(chunk, w2.at); w2.at += chunk.length;
    if (w2.at >= w2.buf.length) finish(id);
  }
  function finish(id) {
    var w = pending[id]; delete pending[id];
    served++; status('connected · ' + served + (served === 1 ? ' link' : ' links'));
    post({ hf: 'relay-res', id: id, ok: true, status: w.h.status, type: w.h.type, body: w.buf.buffer });
  }
  function failAll() { Object.keys(pending).forEach(function (id) { post({ hf: 'relay-res', id: +id, ok: false }); delete pending[id]; }); }

  navigator.serviceWorker.addEventListener('message', function (e) {
    var d = e.data || {};
    if (d.hf !== 'relay-req') return;
    if (!dc || dc.readyState !== 'open') { post({ hf: 'relay-res', id: d.id, ok: false }); return; }
    pending[d.id] = {};
    dc.send(JSON.stringify({ id: d.id, url: d.url }));
  });
  window.addEventListener('pagehide', function () { post({ hf: 'relay-gone' }); });
})();
