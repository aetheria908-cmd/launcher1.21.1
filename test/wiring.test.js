'use strict';
// Cruza automáticamente interfaz ↔ preload ↔ proceso principal: un canal mal escrito falla EN SILENCIO en Electron.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const strs = (src, re) => new Set([...src.matchAll(re)].map((m) => m[1]));
const listIn = (src, name) => { const m = new RegExp(`const ${name} = \\[([\\s\\S]*?)\\];`).exec(src); return new Set([...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1])); };

const app = read('src/renderer/app.js'), preload = read('src/main/preload.js');
const mainSrc = read('src/main/main.js') + read('src/main/game.js');
const INVOKE = listIn(preload, 'INVOKE'), EVENTS = listIn(preload, 'EVENTS');
const used = strs(app, /(?:invoke|call)\(\s*'([a-z0-9-]+:[a-z0-9:-]+)'/g);
const handled = strs(mainSrc, /handle\(\s*'([^']+)'/g);
const listened = strs(app, /bridge\.on\(\s*'([^']+)'/g);
const emitted = strs(mainSrc, /emit\(\s*'([^']+)'/g);

test('cada canal que usa la interfaz está permitido en el preload', () => {
  assert.ok(used.size > 40, 'se detectaron ' + used.size + ' canales');
  assert.deepStrictEqual([...used].filter((c) => !INVOKE.has(c)), [], 'la interfaz usa canales que el preload bloquea');
});
test('cada canal permitido tiene un manejador en el proceso principal (y viceversa)', () => {
  assert.deepStrictEqual([...INVOKE].filter((c) => !handled.has(c)), [], 'canales permitidos sin manejador');
  assert.deepStrictEqual([...handled].filter((c) => !INVOKE.has(c)), [], 'manejadores inalcanzables desde la interfaz');
});
test('los eventos que escucha la interfaz existen y se emiten', () => {
  assert.deepStrictEqual([...listened].filter((c) => !EVENTS.has(c)), [], 'la interfaz escucha eventos no permitidos');
  assert.deepStrictEqual([...EVENTS].filter((c) => !emitted.has(c) && c !== 'ms:code'), [], 'eventos permitidos que nadie emite');
  assert.deepStrictEqual([...emitted].filter((c) => !EVENTS.has(c)), [], 'el principal emite eventos que el preload no deja pasar');
  assert.ok(emitted.has('ms:code') || /emit\('ms:code'/.test(read('src/main/main.js')));
});
test('el HTML solo carga scripts y estilos locales existentes', () => {
  const html = read('src/renderer/index.html');
  for (const m of html.matchAll(/(?:src|href)="([^"#]+)"/g)) { if (/^(https?:|data:)/.test(m[1])) assert.fail('recurso externo en el HTML: ' + m[1]); assert.ok(fs.existsSync(path.join(__dirname, '..', 'src', 'renderer', m[1])), 'falta ' + m[1]); }
  for (const id of [...app.matchAll(/\$\('#([A-Za-z][\w-]*)'\)/g)].map((m) => m[1])) if (!new RegExp(`id="${id}"`).test(html) && !new RegExp(`id: '${id}'`).test(app)) assert.fail('la interfaz busca #' + id + ' y no existe en el HTML');
});
