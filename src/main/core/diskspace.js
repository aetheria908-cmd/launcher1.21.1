'use strict';
// Comprobación de espacio libre ANTES de descargar (evita fallar a mitad con ENOSPC).
const fs = require('fs');
const path = require('path');
let statfs = fs.statfsSync;
const setStatfs = (fn) => { statfs = fn || fs.statfsSync; }; // solo para pruebas

function nearestExisting(p) {
  let d = path.resolve(p);
  for (let i = 0; i < 40; i++) { if (fs.existsSync(d)) return d; const up = path.dirname(d); if (up === d) break; d = up; }
  return d;
}
function freeBytes(dir) {
  try { const s = statfs(nearestExisting(dir)); return Number(s.bavail) * Number(s.bsize); } catch { return null; }
}
const fmt = (n) => (n >= 1073741824 ? (n / 1073741824).toFixed(1) + ' GB' : Math.ceil(n / 1048576) + ' MB');

function ensureSpace(dir, neededBytes) {
  const free = freeBytes(dir);
  if (free === null) return; // no se pudo medir: no se bloquea
  const need = Math.ceil(neededBytes * 1.1) + 100 * 1048576; // margen 10 % + 100 MB
  if (free < need) {
    const e = new Error(`No hay espacio suficiente en el disco: hacen falta unos ${fmt(need)} libres y solo hay ${fmt(free)} (unidad ${path.parse(path.resolve(dir)).root}). Libera espacio o elige otra carpeta en Ajustes → General.`);
    e.code = 'NO_SPACE';
    throw e;
  }
}
module.exports = { ensureSpace, freeBytes, setStatfs };
