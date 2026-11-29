'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), net = require('net');
const ROOT = path.join(__dirname, '..');
const ds = require('../src/main/core/diskspace');
const ws = require('../src/main/core/windowstate');
const { validateManifest } = require('../src/main/core/manifest');
const { parse } = require('../tools/build-changelog');
const { ensureFiles } = require('../src/main/core/files');
const Progress = require('../src/main/core/progress');
const sp = require('../src/main/core/serverping');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aeth-pol-'));

test('espacio en disco: bloquea ANTES de descargar y explica cuánto falta', async () => {
  let hits = 0;
  const srv = http.createServer((q, r) => { hits++; r.writeHead(200, { 'Content-Length': 10 }); r.end('0123456789'); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const f = [{ url: `http://127.0.0.1:${srv.address().port}/a`, dest: path.join(tmp, 'nuevo', 'dir', 'a.bin'), size: 800 * 1048576 }]; // 800 MB (declarado)
  try {
    ds.setStatfs(() => ({ bavail: 500, bsize: 1048576 })); // 500 MB libres
    await assert.rejects(ensureFiles(f, { progress: new Progress(() => {}) }), (e) => e.code === 'NO_SPACE' && /hacen falta unos .* y solo hay 500 MB/.test(e.message) && /Ajustes/.test(e.message));
    assert.strictEqual(hits, 0, 'no descargó nada');
    ds.setStatfs(() => { throw new Error('sin datos'); }); // si no se puede medir, no se bloquea
    ds.ensureSpace(tmp, 1e12);
    ds.setStatfs(() => ({ bavail: 10 * 1024, bsize: 1048576 })); // 10 GB
    assert.doesNotThrow(() => ds.ensureSpace(tmp, 800 * 1048576));
  } finally { ds.setStatfs(null); srv.close(); }
  assert.ok(ds.freeBytes(tmp) > 0, 'medición real');
});
test('ventana: recuerda tamaño/posición y nunca queda fuera de pantalla', () => {
  const one = [{ x: 0, y: 0, width: 1920, height: 1040 }], two = [...one, { x: 1920, y: 0, width: 1280, height: 1024 }];
  assert.deepStrictEqual(ws.sanitize(null, one), { width: 1180, height: 720, maximized: false });
  assert.deepStrictEqual(ws.sanitize({ x: 100, y: 80, width: 1400, height: 800, maximized: true }, one), { width: 1400, height: 800, x: 100, y: 80, maximized: true });
  assert.strictEqual(ws.sanitize({ x: 2000, y: 100, width: 1200, height: 700 }, two).x, 2000, 'en el segundo monitor: se conserva');
  const gone = ws.sanitize({ x: 2000, y: 100, width: 1200, height: 700 }, one); // se quitó el segundo monitor
  assert.ok(gone.x === undefined && gone.y === undefined, 'monitor desaparecido: se centra');
  assert.ok(ws.sanitize({ x: -5000, y: -5000, width: 1200, height: 700 }, one).x === undefined);
  const s = ws.sanitize({ width: 200, height: 100 }, one); assert.deepStrictEqual([s.width, s.height], [1000, 660], 'respeta el mínimo');
  const big = ws.sanitize({ width: 99999, height: 99999 }, one); assert.deepStrictEqual([big.width, big.height], [1920, 1040], 'no excede el monitor');
  assert.deepStrictEqual(ws.sanitize({ width: 'x', x: NaN }, one), { width: 1180, height: 720, maximized: false });
});
test('manifiesto: aviso del administrador (nivel, https, caducidad)', () => {
  const ok = validateManifest({ schemaVersion: 1, announcement: { text: 'Evento este sábado', level: 'warn', url: 'https://discord.gg/x', id: 'evento-1', until: '2026-12-01' } });
  assert.ok(ok.ok); assert.deepStrictEqual(ok.manifest.announcement, { text: 'Evento este sábado', level: 'warn', url: 'https://discord.gg/x', id: 'evento-1', until: '2026-12-01' });
  assert.strictEqual(validateManifest({ schemaVersion: 1, announcement: { text: 'x', level: 'hack' } }).manifest.announcement.level, 'info');
  assert.ok(!validateManifest({ schemaVersion: 1, announcement: { text: 'x', url: 'http://malo.example/x' } }).ok);
  assert.strictEqual(validateManifest({ schemaVersion: 1 }).manifest.announcement.text, '');
  assert.strictEqual(validateManifest({ schemaVersion: 1, announcement: { text: 'a'.repeat(900) } }).manifest.announcement.text.length, 300);
});
test('novedades: el changelog se interpreta bien y el JSON del launcher está al día', () => {
  const r = parse('# Novedades\n\n## 1.2.0\n- **Uno** con `código`\n- Dos\n\n## 1.1.0\n- Tres\n\n## sin-version\n- ignorado\n');
  assert.deepStrictEqual(r, [{ version: '1.2.0', items: ['Uno con código', 'Dos'] }, { version: '1.1.0', items: ['Tres'] }]);
  const cur = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'changelog.json'), 'utf8'));
  assert.deepStrictEqual(cur, parse(fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8')), 'ejecuta: node tools/build-changelog.js');
  assert.strictEqual(cur[0].version, JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version, 'el changelog debe tener una sección para la versión actual');
});
test('estado del servidor: nombres de jugadores conectados (saneados y limitados)', async () => {
  const status = { version: { name: '1.21.1', protocol: 767 }, players: { online: 3, max: 50, sample: [{ name: '§aAlex', id: 'x' }, { name: 'Steve' }, { id: 'sin-nombre' }, ...Array.from({ length: 20 }, (_, i) => ({ name: 'P' + i }))] }, description: 'hola' };
  const server = net.createServer((s) => { let buf = Buffer.alloc(0); s.on('data', (d) => { buf = Buffer.concat([buf, d]); for (;;) { const pk = sp.readPacket(buf); if (!pk) return; buf = buf.subarray(pk.consumed); if (pk.id === 0 && pk.payload.length === 0) s.write(sp.packet(0, sp.mcString(JSON.stringify(status)))); else if (pk.id === 1) s.write(sp.packet(1, pk.payload)); } }); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const res = await sp.pingServer('127.0.0.1', server.address().port, 3000); server.close();
  assert.strictEqual(res.players.sample.length, 12); assert.deepStrictEqual(res.players.sample.slice(0, 2), ['Alex', 'Steve']);
});
