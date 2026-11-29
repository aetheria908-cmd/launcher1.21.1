'use strict';
// Genera config/changelog.json (lo que muestra el launcher en "Novedades") desde CHANGELOG.md.
// Uso: node tools/build-changelog.js   ·   node tools/build-changelog.js --check
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

function parse(md) {
  const out = []; let cur = null;
  for (const line of String(md).split(/\r?\n/)) {
    const h = /^##\s+(\d+\.\d+\.\d+)\s*$/.exec(line);
    if (h) { cur = { version: h[1], items: [] }; out.push(cur); continue; }
    if (/^#{1,6}\s/.test(line)) { cur = null; continue; } // cualquier otro título corta la sección anterior
    const b = /^-\s+(.*\S)\s*$/.exec(line);
    if (b && cur) cur.items.push(b[1].replace(/\*\*/g, '').replace(/`/g, ''));
  }
  return out.filter((e) => e.items.length).slice(0, 6);
}
module.exports = { parse };

if (require.main === module) {
  const json = JSON.stringify(parse(fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8')), null, 2) + '\n';
  const file = path.join(ROOT, 'config', 'changelog.json');
  if (process.argv.includes('--check')) {
    if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== json) { console.error('✘ config/changelog.json no está al día. Ejecuta: node tools/build-changelog.js'); process.exit(1); }
    console.log('✔ changelog al día'); process.exit(0);
  }
  fs.writeFileSync(file, json); console.log('✔ Generado config/changelog.json');
}
