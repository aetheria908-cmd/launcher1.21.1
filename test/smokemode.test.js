'use strict';
// La lógica del modo --smoke-test (la que correrá en Electron real en GitHub) probada con un Electron simulado.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
const runner = path.join(__dirname, '..', 'tools', 'smoke-mock-runner.js');
const go = (scenario) => { const out = fs.mkdtempSync(path.join(os.tmpdir(), 'aeth-so-')); const r = spawnSync(process.execPath, [runner], { env: { ...process.env, SCENARIO: scenario, SMOKE_OUT: out }, encoding: 'utf8', timeout: 30000 }); return { r, out, rep: fs.existsSync(path.join(out, 'smoke-report.json')) ? JSON.parse(fs.readFileSync(path.join(out, 'smoke-report.json'), 'utf8')) : null }; };

test('prueba de humo: todo correcto → salida 0, informe y capturas', () => {
  const { r, out, rep } = go('ok');
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /SMOKE_RESULT .*"ok":true/); assert.match(r.stdout, /hw=off userData=true/, 'usa datos temporales y desactiva la aceleración');
  assert.ok(rep.ok && rep.checks.length >= 10 && rep.checks.every((c) => c.ok), JSON.stringify(rep.checks.filter((c) => !c.ok)));
  for (const f of ['01-aviso-legal.png', '02-pantalla-principal.png']) assert.ok(fs.existsSync(path.join(out, f)), 'falta la captura ' + f);
  assert.ok(rep.checks.some((c) => /preload expone window\.api/.test(c.name)) && rep.checks.some((c) => /NO tiene acceso a Node/.test(c.name)) && rep.checks.some((c) => /safeStorage/.test(c.name)));
});
test('prueba de humo: si el preload falla → salida 1 y dice cuál comprobación falló', () => {
  const { r, rep } = go('nopreload');
  assert.strictEqual(r.status, 1, r.stdout);
  assert.match(r.stdout, /FALLO el preload expone window\.api/); assert.ok(!rep.ok);
  assert.deepStrictEqual(rep.checks.filter((c) => !c.ok && !c.soft).map((c) => c.name), ['el preload expone window.api']);
});
test('prueba de humo: un error de la interfaz hace fallar la prueba', () => {
  const { r, rep } = go('errors');
  assert.strictEqual(r.status, 1); assert.match(rep.errors[0], /x is not a function/);
  assert.match(r.stdout, /FALLO sin errores de consola/);
});
