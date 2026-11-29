'use strict';
// Genera docs/legal/TERMINOS_Y_PRIVACIDAD.md desde config/legal.json (única fuente del texto).
// Uso: node tools/build-legal.js          → escribe el archivo
//      node tools/build-legal.js --check  → falla si el documento no está al día
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

function render(legal, discord) {
  const fill = (t) => String(t).replace(/\{entity\}/g, legal.entity).replace(/\{discord\}/g, discord).replace(/\{version\}/g, legal.version);
  const out = [`# ${legal.title}`, '', `Versión ${legal.version}`, '', '## Resumen', '', ...legal.summary.map((s) => `- ${s}`), ''];
  for (const sec of legal.sections) { out.push(`## ${sec.title}`, '', ...sec.items.map((i) => `- ${fill(i)}`), ''); }
  return out.join('\n');
}
module.exports = { render };

if (require.main === module) {
  const legal = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'legal.json'), 'utf8'));
  const base = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest', 'manifest.base.json'), 'utf8'));
  const md = render(legal, base.urls.discord), file = path.join(ROOT, 'docs', 'legal', 'TERMINOS_Y_PRIVACIDAD.md');
  if (process.argv.includes('--check')) {
    const cur = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    if (cur !== md) { console.error('✘ docs/legal/TERMINOS_Y_PRIVACIDAD.md no está al día. Ejecuta: node tools/build-legal.js'); process.exit(1); }
    console.log('✔ Documento legal al día'); process.exit(0);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, md); console.log('✔ Generado', path.relative(ROOT, file));
}
