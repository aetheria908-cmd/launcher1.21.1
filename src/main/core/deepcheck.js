'use strict';
// Revisión profunda de un Texture Pack con las mismas reglas que aplica Minecraft 1.21.1 al cargarlo:
// nombres de recurso válidos, JSON, PNG/OGG íntegros y referencias (modelos, texturas, sonidos, fuentes) que existan.
const zlib = require('zlib');
const { listEntries, readEntry } = require('./zip');

const NS_RE = /^[a-z0-9_.-]+$/, PATH_RE = /^[a-z0-9/._-]+$/;
const crcTable = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

function pngProblem(b) {
  if (b.length < 33 || b.readUInt32BE(0) !== 0x89504e47 || b.readUInt32BE(4) !== 0x0d0a1a0a) return 'cabecera PNG inválida';
  let p = 8, ended = false;
  while (p + 12 <= b.length) {
    const len = b.readUInt32BE(p), type = b.toString('latin1', p + 4, p + 8);
    if (p + 12 + len > b.length) return 'PNG truncado';
    if (crc32(b.subarray(p + 4, p + 8 + len)) !== b.readUInt32BE(p + 8 + len)) return `CRC incorrecto en el bloque ${type}`;
    p += 12 + len;
    if (type === 'IEND') { ended = true; break; }
  }
  return ended ? null : 'PNG sin IEND (truncado)';
}

const split = (ref, dflt = 'minecraft') => { const i = String(ref).indexOf(':'); return i < 0 ? [dflt, String(ref)] : [ref.slice(0, i), ref.slice(i + 1)]; };

function deepCheck(file) {
  const all = listEntries(file), entries = all.filter((e) => !e.name.endsWith('/'));
  const names = new Set(entries.map((e) => e.name));
  const r = { errors: [], warnings: [], stats: { files: entries.length, json: 0, png: 0, ogg: 0, models: 0, refsChecked: 0, vanillaRefs: 0 } };
  const cap = (arr, msg, limit = 25) => { if (arr.length < limit) arr.push(msg); else if (arr.length === limit) arr.push('… (hay más)'); };
  const read = (e) => readEntry(file, e, 20 * 1024 * 1024);
  const jsonCache = new Map();
  const json = (e) => { if (!jsonCache.has(e.name)) { let v = null; try { v = JSON.parse(read(e).toString('utf8').replace(/^\uFEFF/, '')); } catch { v = undefined; } jsonCache.set(e.name, v); } return jsonCache.get(e.name); };

  for (const e of entries) {
    const m = /^assets\/([^/]+)\/(.+)$/.exec(e.name);
    if (!m) continue;
    const [, ns, p] = m;
    if (!NS_RE.test(ns) || !PATH_RE.test(p)) {
      // Minecraft ignora estos archivos ("Invalid path in pack"): si son contenido útil, no funcionarán.
      if (/\.(png|json|ogg|mcmeta|properties|fsh|vsh)$/i.test(p)) cap(r.errors, `Nombre de recurso inválido (Minecraft lo ignora): ${e.name}  → solo se permiten minúsculas, números y / . _ -`);
      continue;
    }
    if (p.endsWith('.png')) {
      r.stats.png++;
      try { const prob = pngProblem(read(e)); if (prob) cap(r.errors, `PNG dañado: ${e.name} (${prob})`); } catch (x) { cap(r.errors, `No se pudo leer ${e.name}: ${x.message}`); }
    } else if (p.endsWith('.ogg')) {
      r.stats.ogg++;
      try { const b = read(e); if (b.toString('latin1', 0, 4) !== 'OggS') cap(r.errors, `OGG inválido: ${e.name}`); } catch (x) { cap(r.errors, `No se pudo leer ${e.name}: ${x.message}`); }
    } else if (p.endsWith('.json') || p.endsWith('.mcmeta')) {
      r.stats.json++;
      if (json(e) === undefined) cap(r.warnings, `JSON no estricto o roto: ${e.name} (Minecraft puede tolerarlo o no)`);
    }
  }

  const exists = (n) => names.has(n);
  const missing = (what, from, ref) => cap(r.errors, `${what} no existe: ${ref}  (referenciado en ${from})`);
  const refTexture = (from, ref) => { const [ns, p] = split(ref); if (ns === 'minecraft') { r.stats.vanillaRefs++; return; } r.stats.refsChecked++; if (!exists(`assets/${ns}/textures/${p}.png`)) missing('Textura', from, ref); };
  const refModel = (from, ref) => { const [ns, p] = split(ref); if (ns === 'minecraft' || /^builtin\//.test(p)) { r.stats.vanillaRefs++; return; } r.stats.refsChecked++; if (!exists(`assets/${ns}/models/${p}.json`)) missing('Modelo', from, ref); };

  for (const e of entries) {
    let m;
    if ((m = /^assets\/([^/]+)\/models\/.+\.json$/.exec(e.name))) {
      const j = json(e); if (!j || typeof j !== 'object') continue; r.stats.models++;
      if (typeof j.parent === 'string') refModel(e.name, j.parent);
      for (const v of Object.values(j.textures || {})) if (typeof v === 'string' && !v.startsWith('#')) refTexture(e.name, v);
      for (const o of j.overrides || []) if (o && typeof o.model === 'string') refModel(e.name, o.model);
    } else if ((m = /^assets\/([^/]+)\/blockstates\/.+\.json$/.exec(e.name))) {
      const j = json(e); if (!j) continue;
      const visit = (x) => { if (Array.isArray(x)) x.forEach(visit); else if (x && typeof x === 'object') { if (typeof x.model === 'string') refModel(e.name, x.model); Object.values(x).forEach((y) => { if (y && typeof y === 'object') visit(y); }); } };
      visit(j);
    } else if ((m = /^assets\/([^/]+)\/sounds\.json$/.exec(e.name))) {
      const j = json(e); if (!j) continue;
      for (const ev of Object.values(j)) for (const s of (ev && ev.sounds) || []) {
        const o = typeof s === 'string' ? { name: s } : s; if (!o || typeof o.name !== 'string' || o.type === 'event') continue;
        const [ns, p] = split(o.name); if (ns === 'minecraft') { r.stats.vanillaRefs++; continue; }
        r.stats.refsChecked++; if (!exists(`assets/${ns}/sounds/${p}.ogg`)) missing('Sonido', e.name, o.name);
      }
    } else if ((m = /^assets\/([^/]+)\/font\/.+\.json$/.exec(e.name))) {
      const j = json(e); if (!j) continue;
      for (const pr of j.providers || []) {
        if (pr.type === 'bitmap' && typeof pr.file === 'string') { const [ns, p] = split(pr.file); if (ns === 'minecraft') { r.stats.vanillaRefs++; continue; } r.stats.refsChecked++; if (!exists(`assets/${ns}/textures/${p}`)) missing('Textura de fuente', e.name, pr.file); }
        if (pr.type === 'ttf' && typeof pr.file === 'string') { const [ns, p] = split(pr.file); r.stats.refsChecked++; if (ns !== 'minecraft' && !exists(`assets/${ns}/font/${p}`)) missing('Fuente TTF', e.name, pr.file); }
      }
    }
  }
  r.ok = r.errors.length === 0;
  return r;
}
module.exports = { deepCheck, pngProblem };
