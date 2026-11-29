'use strict';
// Informe de diagnóstico para copiar y pegar al pedir ayuda. NO incluye tokens, contraseñas ni la clave de los packs.
const fs = require('fs');
const os = require('os');
const path = require('path');

function tail(file, n, filter) {
  try {
    let lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
    if (filter) lines = lines.filter((l) => filter.test(l));
    return lines.slice(-n);
  } catch { return ['(no disponible)']; }
}
function ls(dir) {
  try { return fs.readdirSync(dir).map((n) => { const s = fs.statSync(path.join(dir, n)); return `${n}  (${(s.size / 1048576).toFixed(2)} MB)`; }); } catch { return ['(no existe)']; }
}
const optLine = (text, key) => { const l = String(text).split(/\r?\n/).find((x) => x.startsWith(key + ':')); return l === undefined ? '(sin esa línea)' : l; };

function build(i) {
  const g = i.gameDir;
  let options = '';
  try { options = fs.readFileSync(path.join(g, 'options.txt'), 'utf8'); } catch { /* sin options */ }
  const out = [];
  const h = (t) => out.push('', '== ' + t + ' ==');
  out.push('DIAGNÓSTICO DEL LAUNCHER');
  h('Sistema');
  out.push(`Launcher ${i.version} · Electron ${process.versions.electron || '?'} · Windows ${os.release()} ${os.arch()} · RAM ${Math.round(os.totalmem() / 1048576)} MB`);
  out.push(`OptiFine: lo exige el servidor/jugador: ${i.optiWanted ? 'SÍ' : 'NO'} · instalado: ${(i.optiInstalled || []).join(', ') || 'no'}`);
  out.push(`Perfil: ${i.settings.profile} · OptiFine instalado y activo: ${i.optifine ? 'SÍ' : 'NO'} · Clave de packs privados en el launcher: ${i.keyPresent ? 'SÍ' : 'NO'}`);
  out.push(`Cuenta seleccionada: ${i.account || '(ninguna)'}`);
  h('Configuración remota');
  out.push(`Origen: ${i.status.source} · errores: ${(i.status.errors || []).join(' | ') || 'ninguno'}`);
  out.push(`Servidor: ${i.server.address}:${i.server.port} (Minecraft ${i.server.minecraftVersion})`);
  h('Texture Packs (según el manifiesto)');
  for (const p of i.packs) {
    out.push(`- ${p.id}: ${p.category}${p.encrypted ? ' · privado' : ''}${p.requiresOptifine ? ' · requiere OptiFine' : ''} · v${p.version} · ${p.blocked ? 'OMITIDO (requiere OptiFine y no lo usas)' : p.installed ? (p.corrupt ? 'DAÑADO' : 'descargado') : 'NO descargado'}${p.outdated ? ' · desactualizado' : ''}`);
  }
  if (!i.packs.length) out.push('(el manifiesto no tiene packs)');
  h('Estado guardado por el launcher');
  for (const [id, r] of Object.entries(i.state.installed || {})) out.push(`- ${id}: archivo=${r.file} válido=${r.valid} cifrado=${!!r.encrypted}`);
  h('Archivos');
  out.push('resourcepacks/ (los privados solo existen mientras se juega):', ...ls(path.join(g, 'resourcepacks')).map((x) => '  ' + x));
  out.push('cache/private/ (copias cifradas):', ...ls(i.privDir).map((x) => '  ' + x));
  h('options.txt');
  for (const k of ['version', 'resourcePacks', 'incompatibleResourcePacks', 'lang']) out.push(optLine(options, k));
  if (!options) out.push('(options.txt no existe todavía)');
  h('Registro de Minecraft (líneas sobre packs/recursos)');
  out.push(...tail(path.join(g, 'logs', 'latest.log'), 25, /ResourceManager|resource ?pack|Removed|pack\.mcmeta|Failed to load|incompatible|optifine/i));
  h('Registro del launcher (últimas líneas)');
  out.push(...tail(i.logFile, 40));
  return out.join('\n');
}
module.exports = { build };
