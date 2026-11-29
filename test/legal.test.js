'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const legal = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'legal.json'), 'utf8'));
const L = require('../src/main/core/legal');
const { render } = require('../tools/build-legal');

test('aviso legal: estructura válida', () => {
  assert.ok(/^\d{4}-\d{2}-\d{2}/.test(legal.version) && legal.title && legal.entity);
  assert.ok(legal.summary.length >= 4);
  const ids = new Set();
  for (const s of legal.sections) { assert.ok(s.id && s.title && s.items.length, s.id); assert.ok(!ids.has(s.id), 'id repetido ' + s.id); ids.add(s.id); for (const i of s.items) assert.ok(typeof i === 'string' && i.length > 10); }
});
test('aviso legal: cubre todo lo que el launcher realmente hace', () => {
  const all = JSON.stringify(legal).toLowerCase();
  for (const t of ['mojang', 'microsoft', 'discord', 'github', 'optifine.net', 'mc-heads.net', 'dpapi', 'telemetría', 'packs privados', 'edad', 'tutor', 'descargas', 'borrar mis datos', 'revocar', 'perfil sin cuenta premium', 'no está afiliado', '{discord}', '{version}'])
    assert.ok(all.includes(t), 'falta mencionar: ' + t);
});
test('aviso legal: lo que declara coincide con el código (destinos de red y telemetría)', () => {
  const src = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (/\.js$/.test(f)) src.push(fs.readFileSync(f, 'utf8')); } };
  walk(path.join(ROOT, 'src'));
  const code = src.join('\n');
  const hosts = new Set([...code.matchAll(/https?:\/\/([a-z0-9.-]+\.[a-z]{2,})/gi)].map((m) => m[1].toLowerCase()));
  const declared = ['mojang', 'minecraft.net', 'microsoft', 'xboxlive', 'minecraftservices', 'discord', 'github', 'optifine.net', 'mc-heads.net', 'microsoftonline'];
  const ignore = /^(127\.0\.0\.1|localhost|w3\.org|www\.w3\.org|insegura|example\.com)$/;
  const undeclared = [...hosts].filter((h) => !ignore.test(h) && !declared.some((d) => h.includes(d)));
  assert.deepStrictEqual(undeclared, [], 'el código se conecta a dominios que el aviso legal no menciona');
  assert.ok(!/analytics|telemetry|sentry|mixpanel|gtag|crashReporter\.start/i.test(code), 'aparece telemetría pero el aviso dice que no hay');
});
test('documento generado al día y consentimiento por versión', () => {
  const base = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest', 'manifest.base.json'), 'utf8'));
  assert.strictEqual(fs.readFileSync(path.join(ROOT, 'docs', 'legal', 'TERMINOS_Y_PRIVACIDAD.md'), 'utf8'), render(legal, base.urls.discord), 'ejecuta: node tools/build-legal.js');
  L.load(ROOT);
  assert.ok(L.consented({ consent: { version: legal.version } }));
  assert.ok(!L.consented({ consent: { version: 'vieja' } })); assert.ok(!L.consented({ consent: null })); assert.ok(!L.consented({}));
});
