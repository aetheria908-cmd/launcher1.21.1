'use strict';
// OptiFine: SOLO fuentes oficiales. No se inventa compatibilidad: se consulta optifine.net.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { getText, download } = require('./http');
const { listEntries } = require('./zip');

const PAGE = 'https://optifine.net/downloads'; // página oficial (la que se abre en el navegador)
const BASE = process.env.AETHERIA_TEST_OPTIFINE_BASE || 'https://optifine.net'; // solo las pruebas cambian esto

async function check(mcVersion) {
  try {
    const html = await getText(BASE + '/downloads');
    const re = new RegExp(`f=((?:preview_)?OptiFine_${mcVersion.replace(/\./g, '\\.')}_[A-Za-z0-9_.\\-]+\\.jar)`, 'g');
    const found = [...new Set([...html.matchAll(re)].map((m) => m[1]))];
    if (!found.length) return { available: false, page: PAGE, reason: `OptiFine no publica (todavía) una versión para Minecraft ${mcVersion} en su web oficial.` };
    const stable = found.filter((f) => !f.startsWith('preview_'));
    return { available: true, stable: stable.length > 0, versions: found, page: PAGE,
      reason: stable.length ? '' : 'Solo hay versiones preliminares (preview), que pueden ser inestables.' };
  } catch (e) {
    return { available: null, page: PAGE, reason: 'No se pudo consultar optifine.net: ' + e.message };
  }
}

function validateJar(file, mcVersion) {
  const base = path.basename(file);
  if (!new RegExp(`^(preview_)?OptiFine_${mcVersion.replace(/\./g, '\\.')}_`).test(base)) throw new Error(`Ese archivo no es OptiFine para Minecraft ${mcVersion}.`);
  const names = listEntries(file).map((e) => e.name);
  if (!names.includes('optifine/Installer.class')) throw new Error('El archivo no contiene el instalador oficial de OptiFine.');
}

// Busca en la carpeta Descargas el OptiFine que el jugador acaba de bajar de la web oficial.
function findDownloaded(dir, mcVersion) {
  const esc = mcVersion.replace(/\./g, '\\.');
  const re = new RegExp('^(preview_)?OptiFine_' + esc + '_[A-Za-z0-9_.\\-]*\\.jar$', 'i');
  try {
    const found = fs.readdirSync(dir).filter((n) => re.test(n)).map((n) => ({ f: path.join(dir, n), t: fs.statSync(path.join(dir, n)).mtimeMs })).sort((a, b) => b.t - a.t);
    return found.length ? found[0].f : null;
  } catch { return null; }
}

function installed(gameDir, mcVersion) {
  try {
    return fs.readdirSync(path.join(gameDir, 'versions')).filter((d) => d.startsWith(mcVersion + '-OptiFine') && fs.existsSync(path.join(gameDir, 'versions', d, d + '.json')));
  } catch { return []; }
}

// Ejecuta el instalador OFICIAL de OptiFine apuntando a nuestra carpeta (APPDATA=<root> → <root>/.minecraft).
function runInstaller({ javaExe, jar, root }) {
  return new Promise((resolve, reject) => {
    const p = spawn(javaExe, ['-cp', jar, 'optifine.Installer'], { env: { ...process.env, APPDATA: root }, windowsHide: false });
    p.on('error', reject);
    p.on('close', (c) => resolve(c));
  });
}

// ---- Descarga oficial automática: página de descargas → página del archivo → enlace directo (todo en optifine.net, por HTTPS)
const editionKey = (name) => { const m = /_([A-Z])(\d+)(?:_|\.)/.exec(name.replace(/^preview_/, '').replace(/^OptiFine_[\d.]+_/, '') + '.'); return m ? m[1].charCodeAt(0) * 1000 + Number(m[2]) : 0; };

async function downloadOfficial({ mcVersion, dir, signal, onBytes }) {
  const html = await getText(BASE + '/downloads', { signal });
  const esc = mcVersion.replace(/\./g, '\\.');
  const re = new RegExp('adloadx\\?f=((?:preview_)?OptiFine_' + esc + '_[A-Za-z0-9_.\\-]+?\\.jar)(?:&(?:amp;)?x=([0-9a-fA-F]+))?', 'g');
  const seen = new Map();
  for (const m of html.matchAll(re)) if (!seen.has(m[1])) seen.set(m[1], m[2] || '');
  if (!seen.size) { const e = new Error(`OptiFine no publica una versión para Minecraft ${mcVersion} en su web oficial.`); e.code = 'NO_OPTIFINE'; throw e; }
  // Se prefiere la versión estable más reciente; las "preview" solo si no hay otra.
  const names = [...seen.keys()].sort((a, b) => (Number(a.startsWith('preview_')) - Number(b.startsWith('preview_'))) || (editionKey(b) - editionKey(a)));
  const name = names[0], x = seen.get(name);
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, name);
  try { validateJar(dest, mcVersion); return { file: dest, name, cached: true }; } catch { fs.rmSync(dest, { force: true }); }
  const ad = await getText(`${BASE}/adloadx?f=${name}${x ? '&x=' + x : ''}`, { signal });
  const link = /downloadx\?f=([A-Za-z0-9_.\-]+)&(?:amp;)?x=([0-9a-fA-F]+)/.exec(ad);
  if (!link) { const e = new Error('No se pudo obtener el enlace de descarga de OptiFine (la web oficial cambió su formato).'); e.code = 'OPTIFINE_PAGE'; throw e; }
  await download(`${BASE}/downloadx?f=${link[1]}&x=${link[2]}`, dest, { signal, onBytes });
  try { validateJar(dest, mcVersion); } catch (err) { fs.rmSync(dest, { force: true }); throw new Error('Lo descargado no es un OptiFine válido: ' + err.message); }
  return { file: dest, name, cached: false };
}

// ---- Instalación SIN ventana: pequeño programa Java que llama a optifine.Installer.doInstall(File)
function ensureHelper(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, 'AetheriaOptifine.class'), bytes = Buffer.from(require('./optifine-helper'), 'base64');
  try { if (fs.readFileSync(f).equals(bytes)) return dir; } catch { /* se escribe */ }
  fs.writeFileSync(f, bytes);
  return dir;
}
function installSilent({ javaExe, jar, gameDir, helperDir, timeoutMs = 180000 }) {
  return new Promise((resolve) => {
    let out = '', done = false;
    const p = spawn(javaExe, ['-cp', ensureHelper(helperDir), 'AetheriaOptifine', jar, gameDir], { windowsHide: true });
    const finish = (r) => { if (!done) { done = true; clearTimeout(t); resolve({ ...r, output: out.slice(-4000) }); } };
    const t = setTimeout(() => { p.kill(); finish({ ok: false, code: -2 }); }, timeoutMs);
    const feed = (d) => { out += d; if (out.length > 20000) out = out.slice(-10000); };
    p.stdout.on('data', feed); p.stderr.on('data', feed);
    p.on('error', (e) => { out += String(e.message); finish({ ok: false, code: -1 }); });
    p.on('close', (code) => finish({ ok: code === 0 && out.includes('AETHERIA_OK'), code }));
  });
}

module.exports = { downloadOfficial, installSilent, ensureHelper, findDownloaded, check, validateJar, installed, runInstaller, PAGE };
