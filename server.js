// Tiger Craft multiplayer server. Run: npm install && npm start
// Settings (environment): PORT, SEED, MODE (survival | creative | peaceful), DATA (save file)
const http = require('http'), fs = require('fs'), path = require('path'), { WebSocketServer } = require('ws');
const PORT = +process.env.PORT || 8080, DATA = process.env.DATA || path.join(__dirname, 'world.json');
const W = { v: 2, seed: (+process.env.SEED || Math.random() * 2 ** 31) | 0, mode: ['survival', 'creative', 'peaceful'].includes(process.env.MODE) ? process.env.MODE : 'survival', time: 800, edits: {}, be: {}, players: {} };
try { Object.assign(W, { v: 1 }, JSON.parse(fs.readFileSync(DATA, 'utf8'))); console.log('World loaded'); } catch (e) { console.log('New world, seed', W.seed); }
let dirty = false; const save = () => { if (!dirty) return; dirty = false; try { fs.writeFileSync(DATA + '.tmp', JSON.stringify(W)); fs.renameSync(DATA + '.tmp', DATA); } catch (e) { console.error('Save failed:', e.message); } };
const page = [path.join(__dirname, 'index.html'), path.join(__dirname, '..', 'index.html')].find(f => fs.existsSync(f));
// the page served here learns that it can join this server, so players never type an address
const html = page ? fs.readFileSync(page, 'utf8').replace('</title>', '</title>\n<script>window.BLOCKCRAFT_SERVER = true</script>') : '';
const srv = http.createServer((q, r) => { if (q.url.split('?')[0] === '/' && html) { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(html); } else { r.writeHead(q.url === '/health' ? 200 : 404); r.end(q.url === '/health' ? 'ok' : 'not found'); } });
const wss = new WebSocketServer({ server: srv, maxPayload: 1 << 20 }), peers = new Map(); let next = 1;
const send = (ws, m) => ws.readyState === 1 && ws.send(JSON.stringify(m)), all = (m, but) => { const s = JSON.stringify(m); for (const p of peers.values()) if (p !== but && p.ws.readyState === 1) p.ws.send(s); };
const int = v => Number.isInteger(v), num = v => typeof v === 'number' && isFinite(v);
wss.on('connection', ws => {
  let me = null, budget = 4000; const refill = setInterval(() => budget = 4000, 1000); ws.alive = true; ws.on('pong', () => ws.alive = true);
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch (e) { return; } if (!m || typeof m !== 'object') return;
    if (!me) { if (m.t !== 'hello' || typeof m.token !== 'string' || m.token.length < 8 || m.token.length > 64) return ws.close(); me = { id: next++, ws, key: 't_' + m.token, name: String(m.name || 'Player').replace(/[^\p{L}\p{N} _.-]/gu, '').slice(0, 16) || 'Player' }; peers.set(me.id, me); send(ws, { t: 'welcome', id: me.id, v: W.v, seed: W.seed, mode: W.mode, time: W.time, edits: Object.entries(W.edits).map(([k, v]) => [...k.split(',').map(Number), v]), be: Object.entries(W.be).map(([k, v]) => [+k[0], k.slice(2), v]), me: W.players[me.key] || null }); all({ t: 'join', n: me.name }, me); console.log(me.name, 'joined'); return; }
    if (m.t === 'b' && Array.isArray(m.e)) { const ok = m.e.filter(e => Array.isArray(e) && e.length === 5 && e.every(int) && e[0] >= 0 && e[0] < 3 && e[2] > 0 && e[2] < 128 && e[4] >= 0 && e[4] < 65536 && budget-- > 0); for (const e of ok) W.edits[e.slice(0, 4).join()] = e[4]; if (ok.length) { dirty = true; all({ t: 'b', e: ok }, me); } }
    else if (m.t === 'p' && [m.x, m.y, m.z, m.yaw, m.pitch].every(num)) all({ t: 'p', id: me.id, n: me.name, d: m.d | 0, x: m.x, y: m.y, z: m.z, yaw: m.yaw, pitch: m.pitch }, me);
    else if (m.t === 'c' && typeof m.m === 'string') { const s = m.m.slice(0, 200).trim(); if (s) all({ t: 'c', n: me.name, m: s }); }
    else if (m.t === 'be' && int(m.d) && m.d >= 0 && m.d < 3 && /^-?\d+,\d+,-?\d+$/.test(m.k)) { if (m.v) W.be[m.d + ',' + m.k] = m.v; else delete W.be[m.d + ',' + m.k]; dirty = true; all({ t: 'be', d: m.d, k: m.k, v: m.v || null }, me); }
    else if (m.t === 'me' && m.p && typeof m.p === 'object' && raw.length < 60000) { W.players[me.key] = m.p; dirty = true; }
  });
  ws.on('close', () => { clearInterval(refill); if (me) { peers.delete(me.id); all({ t: 'leave', id: me.id, n: me.name }); console.log(me.name, 'left'); save(); } }); ws.on('error', () => { });
});
setInterval(() => { if (peers.size) { W.time = (W.time + 20) % 24000; dirty = true; } }, 1000); setInterval(() => all({ t: 'time', v: W.time }), 10000); setInterval(save, 15000);
setInterval(() => { for (const p of peers.values()) { if (!p.ws.alive) { p.ws.terminate(); continue; } p.ws.alive = false; p.ws.ping(); } }, 30000);
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { save(); process.exit(0); });
srv.listen(PORT, () => console.log('Tiger Craft server on port', PORT));
