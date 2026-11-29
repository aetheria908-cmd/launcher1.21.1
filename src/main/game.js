'use strict';
// Orquestador: instalar → actualizar → autenticar → preparar packs → lanzar Minecraft.
const fs = require('fs');
const os = require('os');
const path = require('path');
const paths = require('./core/paths');
const settings = require('./core/settings');
const remote = require('./core/remote');
const Progress = require('./core/progress');
const minecraft = require('./core/minecraft');
const javaMod = require('./core/java');
const launch = require('./core/launch');
const packs = require('./core/packs');
const media = require('./core/media');
const optifine = require('./core/optifine');
const util = require('./core/util');
const log = require('./core/logger');
const accounts = require('./auth/accounts');
const { herr } = require('./core/http');
const legal = require('./core/legal');

let current = null; // operación en curso
let child = null;   // proceso de Minecraft
let appVersion = '0.0.0';
const setVersion = (v) => { appVersion = v; };

async function withTask(kind, emit, fn) {
  if (!legal.consented(settings.get())) throw herr('LEGAL', 'Antes de continuar debes aceptar el aviso legal y los términos de uso.');
  if (current) throw herr('BUSY', 'Ya hay una operación en curso. Espera o cancélala.');
  if (child) throw herr('RUNNING', 'Minecraft ya está en ejecución.');
  const controller = new AbortController();
  current = { controller, kind };
  const progress = new Progress((p) => emit('task:progress', p));
  emit('task:state', { busy: true, kind });
  try { return await fn(controller.signal, progress); }
  finally {
    current = null;
    emit('task:state', { busy: false, kind });
    emit('task:progress', { phase: '', label: '', percent: null, done: 0, total: 0, speed: 0, eta: null });
  }
}
const cancel = () => { if (current) current.controller.abort(); };

// Contexto de OptiFine: los packs que lo requieren solo se instalan/activan si se juega con OptiFine ya instalado.
// OptiFine se usa si el jugador lo eligió o si el servidor lo exige (manifest → server.requireOptifine).
const wantOpti = () => settings.get().profile === 'optifine' || !!remote.server().requireOptifine;
let optiFailed = false; // si falla una vez, no se insiste hasta reiniciar el launcher (o pulsar "Instalar OptiFine")
function optiCtx() {
  return { optifine: wantOpti() && optifine.installed(paths.game(), remote.server().minecraftVersion).length > 0 };
}
const cleanup = () => { try { packs.cleanupPrivate(remote.getManifest(), paths); } catch (e) { log.warn('Limpieza de packs privados: ' + e.message); } };

function ramFor(s) {
  const total = Math.floor(os.totalmem() / 1048576);
  return s.ram.auto ? util.autoRam(total) : util.clampRam(s.ram, total);
}

async function refreshRemote(signal) {
  const man = await remote.refresh({ cacheDir: paths.cache(), appVersion, signal });
  return man;
}

// Instala/actualiza Minecraft, Java, packs y multimedia. Solo descarga lo necesario.
// Descarga OptiFine de su web oficial y lo instala solo. Devuelve el id instalado o null si no pudo (se juega sin él).
async function ensureOptifine({ signal, progress, javaExe, version, emit, jar }) {
  const ver = version.id;
  let list = optifine.installed(paths.game(), ver);
  if (!list.length) {
    try {
      let file = jar;
      if (!file) {
        progress.setPhase('optifine', 'Descargando OptiFine…');
        file = (await optifine.downloadOfficial({ mcVersion: ver, dir: path.join(paths.cache(), 'optifine'), signal, onBytes: (b) => progress.add(b) })).file;
      }
      progress.setPhase('optifine-install', 'Instalando OptiFine…');
      const r = await optifine.installSilent({ javaExe, jar: file, gameDir: paths.game(), helperDir: path.join(paths.cache(), 'optifine-helper') });
      log.info(`OptiFine silencioso: ok=${r.ok} código=${r.code} ${String(r.output).replace(/\s+/g, ' ').slice(-300)}`);
      if (!r.ok) {
        emit('toast', { kind: 'warn', text: 'Se abrirá el instalador de OptiFine: pulsa «Install» en su ventana.' });
        progress.setPhase('optifine-install', 'Esperando al instalador de OptiFine…');
        await optifine.runInstaller({ javaExe, jar: file, root: paths.root() });
      }
      list = optifine.installed(paths.game(), ver);
      if (!list.length) throw new Error('OptiFine no quedó instalado.');
    } catch (e) {
      if (e.code === 'ABORTED') throw e;
      optiFailed = true; log.warn('OptiFine: ' + e.message);
      emit('toast', { kind: 'warn', text: 'No se pudo instalar OptiFine (' + e.message + '). Se juega sin él y los packs que lo requieren se omiten.' });
      return null;
    }
  }
  const pick = list.includes(settings.get().optifineVersion) ? settings.get().optifineVersion : list[list.length - 1];
  if (settings.get().optifineVersion !== pick) settings.patch({ optifineVersion: pick });
  return pick;
}

async function prepare(signal, progress, full = false, emit = () => {}) {
  const s = settings.get();
  const man = remote.getManifest();
  const ver = remote.server().minecraftVersion;
  const { version } = await minecraft.installGame({ versionId: ver, gameDir: paths.game(), progress, signal, full });
  const javaExe = await javaMod.resolveJava({ settings: s, javaVersion: version.javaVersion, runtimeDir: paths.runtime(), cacheDir: paths.cache(), progress, signal, full });
  if (wantOpti() && !optiFailed) await ensureOptifine({ signal, progress, javaExe, version, emit });
  const packRes = await packs.sync({ manifest: man, settings: s, paths, progress, signal, ctx: optiCtx() });
  if (packRes.changed.length) emit('toast', { kind: 'info', text: 'Texture Packs descargados o actualizados: ' + packRes.changed.map((id) => (man.resourcepacks.find((p) => p.id === id) || { name: id }).name).join(', ') });
  try { await media.sync({ manifest: man, settings: s, paths, progress, signal }); } catch (e) { if (e.code === 'ABORTED') throw e; log.warn('Multimedia: ' + e.message); }
  return { javaExe, packRes, version };
}

let minSessionMs = 3000; // una sesión más corta (fallo al arrancar) no cuenta como tiempo jugado
const setMinSession = (ms) => { minSessionMs = ms; };
function recordSession(startedAt, check) {
  const s = settings.get().stats || {}, el = Date.now() - startedAt, patch = {};
  if (el >= minSessionMs) { patch.playSeconds = (s.playSeconds || 0) + Math.round(el / 1000); patch.sessions = (s.sessions || 0) + 1; patch.lastPlayed = new Date().toISOString(); }
  if (check) patch.lastCheck = { at: new Date().toISOString(), ok: check.missing.length === 0, loaded: check.expected.map((x) => x.replace(/^file\//, '')), missing: check.missing.map((x) => x.replace(/^file\//, '')) };
  if (Object.keys(patch).length) settings.patch({ stats: patch });
}

function gate(man) {
  if (man.needsLauncherUpdate) throw herr('LAUNCHER_OUTDATED', man.launcher.message || 'Hay una actualización obligatoria del launcher. Se está descargando; reinicia cuando termine.');
  if (man.maintenance.enabled) throw herr('MAINTENANCE', man.maintenance.message || 'El servidor está en mantenimiento.');
}

function play(emit, opts = {}) {
  const test = !!(opts && opts.test); // modo prueba: abre Minecraft sin conectarse al servidor
  return withTask('play', emit, async (signal, progress) => {
    emit('game:state', { state: 'preparing' });
    try {
      progress.setPhase('manifest', 'Comprobando actualizaciones…');
      const man = await refreshRemote(signal);
      gate(man);
      progress.setPhase('auth', 'Comprobando tu cuenta…');
      const auth = await accounts.resolveForLaunch(remote.authConfig().microsoft.clientId, signal);
      const { javaExe, packRes, version } = await prepare(signal, progress, false, emit);
      progress.setPhase('launch', 'Preparando la instancia…');
      const s = settings.get();
      packs.applyToOptions({ manifest: man, settings: s, paths, ctx: optiCtx() });
      const skipped = packs.blockedList(man, s, optiCtx()).map((p) => p.name);
      if (skipped.length) emit('toast', { kind: 'warn', text: 'Packs omitidos porque requieren OptiFine: ' + skipped.join(', ') + '. Instálalo en Ajustes → OptiFine.' });
      if (packRes.issues.length) emit('toast', { kind: 'error', text: 'Hay packs con problemas y no se activaron: ' + packRes.issues.map((x) => x.id + ' (' + x.errors[0] + ')').join('; ') });
      let versionId = version.id;
      if (optiCtx().optifine) {
        const list = optifine.installed(paths.game(), version.id);
        versionId = list.includes(s.optifineVersion) ? s.optifineVersion : list[list.length - 1];
      }
      const srv = remote.server();
      const cmd = launch.buildCommand({ versionId, gameDir: paths.game(), javaExe, auth, settings: s, ramMb: ramFor(s), server: s.joinServer && !test ? { host: srv.address, port: srv.port } : null, launcherVersion: appVersion });
      if (cmd.rejectedJvm.length) emit('toast', { kind: 'warn', text: 'Argumentos JVM ignorados por seguridad: ' + cmd.rejectedJvm.join(' ') });
      const startedAt = Date.now();
      child = launch.run(cmd, {
        onExit: (code, tail) => {
          child = null;
          let check = null;
          try { // ¿Minecraft cargó de verdad los packs? (lee su registro)
            const v = check = packs.verifyLoaded(paths, remote.getManifest(), settings.get(), optiCtx());
            if (v && v.missing.length) { log.warn('Packs NO cargados: ' + v.missing.join(', ') + ' | ' + v.reasons.join(' | ')); emit('toast', { kind: 'error', text: 'Minecraft NO cargó estos Texture Packs: ' + v.missing.map((x) => x.replace(/^file\//, '')).join(', ') + (v.reasons[0] ? ' — ' + v.reasons[0].slice(-140) : '') }); }
            else if (v && v.expected.length) { log.info('Packs cargados: ' + v.expected.join(', ')); emit('toast', { kind: 'ok', text: 'Texture Packs cargados correctamente en Minecraft: ' + v.expected.map((x) => x.replace(/^file\//, '').replace(/\.zip$/, '')).join(', ') }); }
          } catch (e) { log.warn('Verificación de packs: ' + e.message); }
          try { recordSession(startedAt, check); } catch (e) { log.warn('Estadísticas: ' + e.message); }
          cleanup(); // los packs privados no se quedan descifrados en disco
          emit('game:state', { state: 'idle' });
          log.info('Minecraft terminó con código ' + code);
          if (code !== 0) emit('game:crash', { code, tail: tail.slice(-25) });
        },
      });
      emit('game:state', { state: 'running' });
      return { pid: child.pid, auth: auth.type };
    } catch (e) { cleanup(); emit('game:state', { state: 'idle' }); throw e; }
  });
}

// Instala y actualiza sin lanzar (primer arranque, botón "Comprobar actualizaciones").
function update(emit, full = false) {
  return withTask(full ? 'repair' : 'update', emit, async (signal, progress) => {
    progress.setPhase('manifest', 'Comprobando actualizaciones…');
    gate0(await refreshRemote(signal));
    try {
      const r = await prepare(signal, progress, full, emit);
      return { changedPacks: r.packRes.changed, issues: r.packRes.issues };
    } finally { cleanup(); }
  });
}
function gate0(man) { if (man.needsLauncherUpdate) log.warn('Actualización obligatoria del launcher pendiente'); }

function installState() {
  const ver = remote.server().minecraftVersion;
  const g = paths.game();
  return { version: ver, installed: fs.existsSync(path.join(g, 'versions', ver, ver + '.jar')) && fs.existsSync(path.join(g, 'versions', ver, ver + '.json')), running: !!child, busy: !!current };
}

function packInstall(emit, id, on) {
  const s = settings.get();
  const op = { ...(s.optionalPacks[id] || {}), installed: on, enabled: on ? true : false };
  settings.patch({ optionalPacks: { [id]: op } });
  return withTask('packs', emit, async (signal, progress) => { try { await packs.sync({ manifest: remote.getManifest(), settings: settings.get(), paths, progress, signal, ctx: optiCtx() }); } finally { cleanup(); } });
}
function packRepair(emit) {
  return withTask('packs', emit, async (signal, progress) => { try { return await packs.sync({ manifest: remote.getManifest(), settings: settings.get(), paths, progress, signal, ctx: optiCtx() }); } finally { cleanup(); } });
}
function packToggle(id, enabled) { const s = settings.get(); settings.patch({ optionalPacks: { [id]: { ...(s.optionalPacks[id] || { installed: true }), enabled: !!enabled } } }); }
function packPriority(id, delta) {
  const man = remote.getManifest(); const s = settings.get();
  const p = man.resourcepacks.find((x) => x.id === id); if (!p) throw new Error('Pack desconocido');
  const cur = s.packPriority[id] !== undefined ? s.packPriority[id] : p.priority || 0;
  settings.patch({ packPriority: { [id]: cur + (delta > 0 ? 1 : -1) } });
}

function cleanTemp() {
  let freed = 0;
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (e.name.endsWith('.part') || e.name.endsWith('.tmp')) { freed += fs.statSync(f).size; fs.rmSync(f, { force: true }); } } };
  try { walk(paths.root()); } catch { /* ignorar */ }
  try { fs.rmSync(path.join(paths.userData(), 'logs', 'launcher.log.old'), { force: true }); } catch { /* ignorar */ }
  return freed;
}

async function optifineInfo() {
  const ver = remote.server().minecraftVersion;
  return { check: await optifine.check(ver), installed: optifine.installed(paths.game(), ver), mcVersion: ver };
}
// Botón "Instalar OptiFine automáticamente": descarga de la web oficial y lo instala (reintenta aunque haya fallado antes).
function optifineAuto(emit) {
  return withTask('optifine', emit, async (signal, progress) => {
    optiFailed = false;
    const { javaExe, version } = await prepare(signal, progress, false, emit); cleanup();
    const ver = optifine.installed(paths.game(), version.id);
    if (!ver.length) throw new Error('OptiFine no quedó instalado. Mira el registro (Ajustes → General → Diagnóstico).');
    return ver;
  });
}
function optifineInstall(emit, jar) {
  return withTask('optifine', emit, async (signal, progress) => {
    const ver = remote.server().minecraftVersion;
    optifine.validateJar(jar, ver);
    optiFailed = false;
    const { javaExe, version } = await prepare(signal, progress, false, emit); cleanup();
    const id = await ensureOptifine({ signal, progress, javaExe, version, emit, jar });
    const list = optifine.installed(paths.game(), ver);
    if (!id || !list.length) throw new Error('OptiFine no quedó instalado. Mira el registro (Ajustes → General → Diagnóstico).');
    settings.patch({ profile: 'optifine', optifineVersion: list[list.length - 1] });
    return list;
  });
}

module.exports = { setMinSession, optifineAuto, wantOpti, optiCtx, cleanup, play, update, cancel, installState, packInstall, packRepair, packToggle, packPriority, cleanTemp, optifineInfo, optifineInstall, setVersion, refreshRemote, ramFor, isRunning: () => !!child, isBusy: () => !!current, withTask };
