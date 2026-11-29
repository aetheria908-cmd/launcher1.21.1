'use strict';
// Revisión profunda de un pack (.zip). Uso: node tools/verify-pack.js <pack.zip>
const fs = require('fs');
const { inspectPack } = require('../src/main/core/packcheck');
const { deepCheck } = require('../src/main/core/deepcheck');
const file = process.argv[2];
if (!file || !fs.existsSync(file)) { console.error('Uso: node tools/verify-pack.js <pack.zip>'); process.exit(2); }
const a = inspectPack(file), d = deepCheck(file);
console.log(`Archivo: ${file}\nEstructura (pack.mcmeta, pack_format ${a.info.packFormat ?? '?'}): ${a.ok ? 'OK' : 'ERRORES'}${a.warnings.length ? ' · avisos: ' + a.warnings.join(' | ') : ''}`);
for (const e of a.errors) console.log('  ERROR:', e);
const s = d.stats;
console.log(`Contenido: ${s.files} archivos · ${s.png} PNG · ${s.ogg} OGG · ${s.json} JSON · ${s.models} modelos · ${s.refsChecked} referencias propias comprobadas (+${s.vanillaRefs} a Minecraft base, no verificables aquí)`);
for (const e of d.errors) console.log('  ERROR:', e);
for (const w of d.warnings) console.log('  AVISO:', w);
const ok = a.ok && d.ok;
console.log(ok ? '✔ Sin problemas encontrados' : '✘ Se encontraron problemas');
process.exit(ok ? 0 : 1);
