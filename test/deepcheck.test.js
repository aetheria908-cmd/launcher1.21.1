'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), zlib = require('zlib');
const { makeZip } = require('./helpers');
const { deepCheck, pngProblem } = require('../src/main/core/deepcheck');
const opt = require('../src/main/core/options');
const { listEntries, readEntry } = require('../src/main/core/zip');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aeth-deep-'));

const crcT = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const body = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(body)); return Buffer.concat([l, body, c]); };
function png() { const ih = Buffer.alloc(13); ih.writeUInt32BE(1, 0); ih.writeUInt32BE(1, 4); ih[8] = 8; ih[9] = 6; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(Buffer.from([0, 0, 0, 0, 0]))), chunk('IEND', Buffer.alloc(0))]); }
const MC = '{"pack":{"pack_format":34,"description":"x"}}';

test('PNG: detecta vacío, truncado y CRC dañado', () => {
  assert.strictEqual(pngProblem(png()), null);
  assert.ok(pngProblem(Buffer.alloc(0))); assert.ok(pngProblem(png().subarray(0, 40)));
  const bad = Buffer.from(png()); bad[40] ^= 0xff; assert.match(pngProblem(bad), /CRC/);
});
test('pack correcto con referencias propias y a Minecraft base', () => {
  const f = path.join(tmp, 'ok.zip');
  makeZip(f, { 'pack.mcmeta': MC, 'assets/rpg/textures/item/espada.png': png(), 'assets/rpg/models/item/espada.json': JSON.stringify({ parent: 'minecraft:item/handheld', textures: { layer0: 'rpg:item/espada' } }),
    'assets/minecraft/models/item/diamond_sword.json': JSON.stringify({ parent: 'item/handheld', textures: { layer0: 'item/diamond_sword' }, overrides: [{ predicate: { custom_model_data: 1 }, model: 'rpg:item/espada' }] }),
    'assets/rpg/sounds.json': JSON.stringify({ intro: { sounds: [{ name: 'rpg:intro', stream: true }, 'minecraft:ambient/cave/cave1'] } }), 'assets/rpg/sounds/intro.ogg': Buffer.from('OggS....'),
    'assets/rpg/font/default.json': JSON.stringify({ providers: [{ type: 'bitmap', file: 'rpg:font/glifos.png', chars: ['a'] }] }), 'assets/rpg/textures/font/glifos.png': png() });
  const r = deepCheck(f); assert.deepStrictEqual(r.errors, []); assert.ok(r.ok); assert.ok(r.stats.refsChecked >= 4 && r.stats.vanillaRefs >= 3);
});
test('pack con problemas: nombres inválidos, PNG roto, referencias rotas, OGG falso', () => {
  const f = path.join(tmp, 'bad.zip');
  makeZip(f, { 'pack.mcmeta': MC, 'assets/minecraft/textures/item/Espada.png': png(), 'assets/minecraft/textures/item/copia - Copy.png': png(), 'assets/minecraft/textures/block/vacio.png': Buffer.from('no es png'),
    'assets/rpg/models/item/a.json': JSON.stringify({ parent: 'rpg:item/no_existe', textures: { layer0: 'rpg:item/falta', particle: '#layer0' } }),
    'assets/rpg/sounds.json': JSON.stringify({ e: { sounds: ['rpg:falta'] } }), 'assets/rpg/sounds/x.ogg': Buffer.from('MP3 en realidad'), 'assets/rpg/models/roto.json': '{ esto no es json' });
  const r = deepCheck(f), t = r.errors.join('\n');
  assert.match(t, /Nombre de recurso inválido.*Espada\.png/); assert.match(t, /Copy\.png/); assert.match(t, /PNG dañado.*vacio\.png/);
  assert.match(t, /Modelo no existe: rpg:item\/no_existe/); assert.match(t, /Textura no existe: rpg:item\/falta/); assert.match(t, /Sonido no existe: rpg:falta/); assert.match(t, /OGG inválido/);
  assert.ok(r.warnings.some((w) => /roto\.json/.test(w))); assert.ok(!r.ok);
});

// ---- Simulación de net.minecraft.client.Options#loadSelectedResourcePacks (1.21.1): ¿qué packs selecciona el juego?
function simulateMinecraft(optionsText, packsDir, current = 34) {
  const lines = opt.parse(optionsText), wanted = opt.packList(opt.get(lines, 'resourcePacks')), incompat = opt.packList(opt.get(lines, 'incompatibleResourcePacks')), repo = {}, log = [];
  for (const f of fs.readdirSync(packsDir).filter((n) => n.endsWith('.zip'))) {
    const file = path.join(packsDir, f), j = JSON.parse(readEntry(file, listEntries(file).find((x) => x.name === 'pack.mcmeta')).toString('utf8')), sf = j.pack.supported_formats;
    let [lo, hi] = Array.isArray(sf) ? sf : [j.pack.pack_format, j.pack.pack_format];
    repo['file/' + f] = { compatible: current >= lo && current <= hi };
  }
  const selected = [];
  for (const s of wanted) { if (s === 'vanilla') { selected.push(s); continue; } const p = repo[s]; if (!p) { log.push('missing ' + s); continue; } if (!p.compatible && !incompat.includes(s)) { log.push('incompatible ' + s); continue; } selected.push(s); }
  return { selected, log };
}
test('options.txt del launcher → el juego selecciona los packs (y detecta uno incompatible o ausente)', async () => {
  const packs = require('../src/main/core/packs'), Progress = require('../src/main/core/progress');
  const e = (p) => { fs.mkdirSync(p, { recursive: true }); return p; };
  const g = path.join(tmp, 'game'); const paths = { game: () => e(g), packs: () => e(g + '/resourcepacks'), state: () => e(g + '/state'), cache: () => e(g + '/cache') };
  makeZip(paths.packs() + '/A.zip', { 'pack.mcmeta': MC, 'assets/a/x.txt': 'a' });
  makeZip(paths.packs() + '/Vieja.zip', { 'pack.mcmeta': '{"pack":{"pack_format":15,"description":"v"}}', 'assets/a/x.txt': 'a' });
  const http = require('http'), buf = fs.readFileSync(paths.packs() + '/A.zip'), srv = http.createServer((q, s) => { s.writeHead(200, { 'Content-Length': buf.length }); s.end(buf); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const crypto = require('crypto'), sha = crypto.createHash('sha256').update(buf).digest('hex');
  const m = { resourcepacks: [{ id: 'a', name: 'A', category: 'required', file: 'A.zip', url: 'http://127.0.0.1:' + srv.address().port + '/A.zip', sha256: sha, size: buf.length, priority: 0, version: '1' }] };
  const settings = { optionalPacks: {}, packPriority: {}, graphics: { apply: false }, lang: 'es_es' };
  await packs.sync({ manifest: m, settings, paths, progress: new Progress(() => {}) }); srv.close();
  packs.applyToOptions({ manifest: m, settings, paths });
  let sim = simulateMinecraft(fs.readFileSync(g + '/options.txt', 'utf8'), paths.packs());
  assert.deepStrictEqual(sim.selected, ['vanilla', 'file/A.zip']); assert.deepStrictEqual(sim.log, []);
  const withOld = fs.readFileSync(g + '/options.txt', 'utf8').replace('"file/A.zip"', '"file/A.zip","file/Vieja.zip","file/Borrado.zip"');
  sim = simulateMinecraft(withOld, paths.packs());
  assert.deepStrictEqual(sim.selected, ['vanilla', 'file/A.zip']); assert.deepStrictEqual(sim.log, ['incompatible file/Vieja.zip', 'missing file/Borrado.zip']);
});
