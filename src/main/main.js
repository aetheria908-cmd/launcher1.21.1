'use strict';
const { app, BrowserWindow, ipcMain, shell, dialog, Menu, screen } = require('electron');
const path = require('path');
const os = require('os');
const { pathToFileURL } = require('url');
const fs = require('fs');
const paths = require('./core/paths');
const log = require('./core/logger');
const settings = require('./core/settings');
const store = require('./core/store');
const remote = require('./core/remote');
const packs = require('./core/packs');
const media = require('./core/media');
const util = require('./core/util');
const { pingServer } = require('./core/serverping');
const game = require('./game');
const diag = require('./core/diag');
const legal = require('./core/legal');
const privacy = require('./core/privacy');
const windowstate = require('./core/windowstate');
const optifineMod = require('./core/optifine');
const { getPackKey } = require('./core/secrets');
const accounts = require('./auth/accounts');
const ms = require('./auth/microsoft');
const discord = require('./auth/discord');

// Errores inesperados del propio launcher: quedan en el registro en vez de perderse.
process.on('uncaughtException', (e) => { try { log.error(e); } catch { /* sin registro */ } });
process.on('unhandledRejection', (e) => { try { log.error(e instanceof Error ? e : new Error(String(e))); } catch { /* sin registro */ } });

// Modo "prueba de humo" (CI): datos temporales, sin red, sin instancia única. Ver src/main/smoke.js
const SMOKE = process.argv.includes('--smoke-test');
const smokeOut = (process.argv.find((a) => a.startsWith('--smoke-out=')) || '').slice(12) || path.join(process.cwd(), 'smoke-out');
const collected = { errors: [] }; // errores de la interfaz (consola, preload, render)
if (SMOKE) {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'aeth-smoke-'));
  for (const [k, v] of [['userData', 'user'], ['appData', 'appdata']]) { fs.mkdirSync(path.join(t, v), { recursive: true }); app.setPath(k, path.join(t, v)); }
  app.disableHardwareAcceleration();
}
if (!SMOKE && !app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

let win = null;
let bgStarted = false;
const consented = () => legal.consented(settings.get());
let msAbort = null;
let discordAbort = null;
const emit = (ch, p) => { if (win && !win.isDestroyed()) win.webContents.send(ch, p); };

function loadChangelog() { try { return JSON.parse(fs.readFileSync(path.join(paths.appDir(), 'config', 'changelog.json'), 'utf8')); } catch { return []; } }

function openExternal(url) {
  let u; try { u = new URL(url); } catch { throw new Error('URL no válida'); }
  if (u.protocol !== 'https:') throw new Error('Solo se pueden abrir enlaces https');
  return shell.openExternal(u.toString());
}

function friendly(e) {
  const m = (e && e.message) || String(e);
  if (['ENOTFOUND', 'ECONNREFUSED', 'EAI_AGAIN', 'ECONNRESET', 'ETIMEDOUT'].includes(e && e.code)) return 'No hay conexión a Internet o el servidor no responde.';
  if (e && e.code === 'ENOSPC') return 'No hay espacio suficiente en el disco.';
  if (e && (e.code === 'EACCES' || e.code === 'EPERM')) return 'Sin permisos para escribir en la carpeta: ' + m;
  return m;
}
function handle(ch, fn) {
  ipcMain.handle(ch, async (e, ...a) => {
    if (!win || e.sender !== win.webContents) return { ok: false, error: 'No autorizado' };
    try { return { ok: true, data: await fn(...a) }; } catch (err) {
      if (err.code !== 'ABORTED') log.error(err);
      return { ok: false, error: err.code === 'ABORTED' ? 'Operación cancelada' : friendly(err), code: err.code };
    }
  });
}

function createWindow() {
  const ws = windowstate.sanitize(settings.get().window, screen.getAllDisplays().map((d) => d.workArea));
  win = new BrowserWindow({
    width: ws.width, height: ws.height, ...(ws.x !== undefined ? { x: ws.x, y: ws.y } : {}), minWidth: 1000, minHeight: 660, frame: false, backgroundColor: '#0c0a10', show: false, title: remote.brand().name,
    icon: path.join(paths.appDir(), 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, autoplayPolicy: 'no-user-gesture-required' },
  });
  win.once('ready-to-show', () => { if (ws.maximized) win.maximize(); win.show(); });
  let saveT = null;
  const saveBounds = () => { try { if (!win || win.isDestroyed() || win.isMinimized()) return; const b = win.getNormalBounds(); settings.patch({ window: { x: b.x, y: b.y, width: b.width, height: b.height, maximized: win.isMaximized() } }); } catch { /* ignorar */ } };
  const saveSoon = () => { clearTimeout(saveT); saveT = setTimeout(saveBounds, 600); };
  for (const ev of ['resize', 'move', 'maximize', 'unmaximize']) win.on(ev, saveSoon);
  win.on('close', () => { clearTimeout(saveT); saveBounds(); });
  // Diagnóstico: errores de la interfaz al registro; F12 o Ctrl+Mayús+I abren las herramientas de desarrollo.
  win.webContents.on('console-message', (e, level, message, line, source) => { if ((level >= 2 || (e && e.level === 'error')) ) collected.errors.push(String(message || (e && e.message)).slice(0, 300)); if ((level >= 2 || (e && e.level === 'error')) ) log.warn(`[interfaz] ${message || (e && e.message)} (${source || (e && e.sourceId)}:${line || (e && e.lineNumber)})`); });
  win.webContents.on('preload-error', (_e, p, err) => { collected.errors.push('preload: ' + (err && err.message)); log.error('Error en preload ' + p + ': ' + (err && err.stack)); });
  win.webContents.on('did-fail-load', (_e, code, desc) => collected.errors.push('no cargó la página: ' + code + ' ' + desc));
  win.webContents.on('render-process-gone', (_e, d) => { collected.errors.push('la interfaz se cerró: ' + d.reason); log.error('La interfaz se cerró: ' + d.reason); });
  win.webContents.on('before-input-event', (ev, input) => { if (input.type === 'keyDown' && (input.key === 'F12' || (input.control && input.shift && String(input.key).toLowerCase() === 'i'))) win.webContents.toggleDevTools(); });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { try { openExternal(url); } catch { /* ignorar */ } return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) e.preventDefault(); });
  win.on('closed', () => { win = null; });
}

function registerHandlers() {
  const R = remote;
  handle('app:init', () => ({
    legal: { doc: legal.get(), consented: consented() }, changelog: loadChangelog(),
    brand: R.brand(), server: R.server(), urls: R.urls(), settings: settings.get(), version: app.getVersion(), install: game.installState(),
    accounts: accounts.list(), discord: accounts.discord(), manifest: { status: R.getStatus(), announcement: R.getManifest().announcement, maintenance: R.getManifest().maintenance, needsLauncherUpdate: R.getManifest().needsLauncherUpdate, launcherMessage: R.getManifest().launcher.message },
    auth: { microsoft: !!R.authConfig().microsoft.clientId, discord: !!R.authConfig().discord.clientId },
    paths: { root: paths.root(), game: paths.game() },
  }));
  handle('win:minimize', () => win.minimize());
  handle('win:maximize', () => (win.isMaximized() ? win.unmaximize() : win.maximize()));
  handle('win:close', () => win.close());
  handle('shell:open', (url) => openExternal(url));

  handle('manifest:refresh', async () => {
    if (!consented()) return R.getStatus();
    const man = await game.refreshRemote();
    emit('remote:updated', { server: R.server(), urls: R.urls(), announcement: man.announcement, maintenance: man.maintenance, needsLauncherUpdate: man.needsLauncherUpdate, status: R.getStatus() });
    return R.getStatus();
  });
  handle('news:get', () => (consented() ? R.news(paths.cache()) : { items: [] }));
  handle('server:status', () => { if (!consented()) return { online: false, reason: 'pendiente de aceptar el aviso legal' }; const s = R.server(); return pingServer(s.address, s.port).then((r) => ({ ...r, address: s.address, port: s.port, required: s.minecraftVersion })); });
  handle('media:get', () => ({ ...media.current({ manifest: R.getManifest(), settings: settings.get(), paths }), audio: settings.get().audio }));

  handle('accounts:list', () => ({ accounts: accounts.list(), discord: accounts.discord() }));
  handle('accounts:select', (id) => { accounts.select(id); return accounts.list(); });
  handle('accounts:remove', (id) => { accounts.remove(id); return accounts.list(); });
  handle('auth:offline', (name) => { accounts.addOffline(String(name || '').trim()); return accounts.list(); });
  handle('auth:ms:start', async () => {
    if (msAbort) msAbort.abort();
    msAbort = new AbortController();
    const sig = msAbort.signal; const cid = R.authConfig().microsoft.clientId;
    try {
      const dc = await ms.startDeviceCode(cid, sig);
      emit('ms:code', { userCode: dc.user_code, uri: dc.verification_uri, expiresIn: dc.expires_in });
      openExternal(dc.verification_uri);
      const tok = await ms.pollToken(cid, dc, sig);
      accounts.addMicrosoft(await ms.loginWithTokens(tok, sig));
      return accounts.list();
    } finally { msAbort = null; }
  });
  handle('auth:ms:cancel', () => { if (msAbort) msAbort.abort(); });
  handle('auth:discord:login', async () => {
    if (discordAbort) discordAbort.abort();
    discordAbort = new AbortController();
    try { const p = await discord.login(R.authConfig().discord, openExternal, discordAbort.signal); accounts.setDiscord(p); return accounts.discord(); }
    finally { discordAbort = null; }
  });
  handle('auth:discord:logout', () => { if (discordAbort) discordAbort.abort(); accounts.clearDiscord(); return null; });

  handle('legal:accept', (opts) => {
    settings.patch({ consent: { version: legal.get().version, at: new Date().toISOString(), avatar: !!(opts && opts.avatar) } });
    startBackground();
    return settings.get().consent;
  });
  handle('legal:set-avatar', (on) => { const c = settings.get().consent; if (!c) throw new Error('Primero acepta el aviso legal'); return settings.patch({ consent: { ...c, avatar: !!on } }).consent; });
  handle('legal:revoke', () => { settings.patch({ consent: null }); setTimeout(() => app.quit(), 400); });
  handle('legal:wipe', () => {
    if (game.isRunning() || game.isBusy()) throw new Error('Cierra Minecraft y espera a que terminen las descargas antes de borrar tus datos.');
    privacy.wipeLocalData({ paths, store, settings });
    return true;
  });
  handle('settings:get', () => settings.get());
  handle('settings:set', (patch) => {
    const s = settings.patch(patch);
    if (patch && patch.installDir !== undefined) paths.setRoot(s.installDir);
    return s;
  });
  handle('settings:reset', () => settings.reset());
  handle('system:memory', () => { const t = Math.floor(require('os').totalmem() / 1048576); return { totalMb: t, ...util.memoryLimits(t), auto: util.autoRam(t) }; });
  handle('dialog:folder', async () => { const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] }); return r.canceled ? null : r.filePaths[0]; });
  handle('dialog:file', async (kind) => {
    const filters = kind === 'java' ? [{ name: 'Java', extensions: ['exe'] }] : [{ name: 'OptiFine', extensions: ['jar'] }];
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters });
    return r.canceled ? null : r.filePaths[0];
  });

  handle('game:play', (opts) => game.play(emit, opts));
  handle('game:update', () => game.update(emit, false));
  handle('game:repair', () => game.update(emit, true));
  handle('task:cancel', () => game.cancel());
  handle('game:clean', () => game.cleanTemp());
  handle('game:open-folder', () => shell.openPath(paths.game()));
  handle('game:open-logs', () => shell.showItemInFolder(log.file()));
  handle('shots:list', () => {
    const d = path.join(paths.game(), 'screenshots');
    try { return fs.readdirSync(d).filter((n) => /\.(png|jpe?g)$/i.test(n)).map((n) => { const f = path.join(d, n), st = fs.statSync(f); return { name: n, mtime: st.mtimeMs, size: st.size, url: pathToFileURL(f).toString() }; }).sort((a, b) => b.mtime - a.mtime).slice(0, 200); } catch { return []; }
  });
  handle('shots:reveal', (name) => { const f = util.safeJoin(path.join(paths.game(), 'screenshots'), String(name)); if (!fs.existsSync(f)) throw new Error('La captura ya no existe'); shell.showItemInFolder(f); });
  handle('game:open-screenshots', () => { const d = path.join(paths.game(), 'screenshots'); fs.mkdirSync(d, { recursive: true }); return shell.openPath(d); });

  const plist = (deep) => packs.list({ manifest: R.getManifest(), settings: settings.get(), paths, deep, ctx: game.optiCtx() });
  handle('packs:list', () => plist(false));
  handle('packs:install', async (id) => { await game.packInstall(emit, id, true); return plist(false); });
  handle('packs:uninstall', async (id) => { await game.packInstall(emit, id, false); return plist(false); });
  handle('packs:toggle', (id, on) => { game.packToggle(id, on); return plist(false); });
  handle('packs:priority', (id, d) => { game.packPriority(id, d); return plist(false); });
  handle('packs:active', () => packs.activeInOptions(paths, R.getManifest()));
  handle('packs:verify', async () => {
    const before = await plist(true);
    if (before.some((p) => p.corrupt || p.outdated)) await game.packRepair(emit);
    return { before, after: await plist(true) };
  });

  handle('optifine:info', () => game.optifineInfo());
  handle('optifine:open', () => openExternal(require('./core/optifine').PAGE));
  handle('optifine:auto', () => game.optifineAuto(emit));
  handle('optifine:install', async (mode) => {
    if (mode === 'auto') {
      const f = optifineMod.findDownloaded(app.getPath('downloads'), R.server().minecraftVersion);
      if (!f) throw new Error('No encuentro OptiFine_' + R.server().minecraftVersion + '_*.jar en tu carpeta Descargas. Descárgalo desde la página oficial y vuelve a intentarlo, o usa "Elegir archivo…".');
      return game.optifineInstall(emit, f);
    }
    const r = await dialog.showOpenDialog(win, { title: 'Selecciona el OptiFine .jar descargado', properties: ['openFile'], filters: [{ name: 'OptiFine', extensions: ['jar'] }] });
    if (r.canceled) return null;
    return game.optifineInstall(emit, r.filePaths[0]);
  });
  handle('diag:report', async () => {
    const man = R.getManifest(), s = settings.get(), ctx = game.optiCtx();
    const sel = accounts.list().find((a) => a.selected);
    return diag.build({ version: app.getVersion(), settings: s, optifine: ctx.optifine, optiWanted: game.wantOpti(), optiInstalled: optifineMod.installed(paths.game(), R.server().minecraftVersion), keyPresent: !!getPackKey(), account: sel ? `${sel.name} (${sel.type})` : '', status: R.getStatus(), server: R.server(),
      packs: await packs.list({ manifest: man, settings: s, paths, ctx }), state: packs.loadState(paths), gameDir: paths.game(), privDir: require('path').join(paths.cache(), 'private'), logFile: log.file() });
  });
}

function initUpdater() {
  if (!app.isPackaged) return;
  try {
    const { autoUpdater } = require('electron-updater');
    autoUpdater.logger = null;
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.on('checking-for-update', () => emit('update:state', { state: 'checking' }));
    autoUpdater.on('update-available', (i) => emit('update:state', { state: 'downloading', version: i.version, percent: 0 }));
    autoUpdater.on('download-progress', (p) => emit('update:state', { state: 'downloading', percent: Math.round(p.percent) }));
    autoUpdater.on('update-not-available', () => emit('update:state', { state: 'none' }));
    autoUpdater.on('update-downloaded', (i) => emit('update:state', { state: 'ready', version: i.version }));
    autoUpdater.on('error', (e) => { log.warn('Actualizador: ' + e.message); emit('update:state', { state: 'error' }); });
    handle('update:install', () => autoUpdater.quitAndInstall());
    autoUpdater.checkForUpdates().catch((e) => log.warn('Actualizador: ' + e.message));
  } catch (e) { log.warn('No se pudo iniciar el actualizador: ' + e.message); }
}

async function runSmoke() {
  const watchdog = setTimeout(() => { console.log('SMOKE_RESULT ' + JSON.stringify({ ok: false, error: 'tiempo agotado' })); app.exit(3); }, 90000);
  let code = 1;
  try {
    const rep = await require('./smoke').run({ win, collected, outDir: smokeOut, safeStorage: require('electron').safeStorage, version: app.getVersion() });
    for (const c of rep.checks) console.log(`${c.ok ? 'OK  ' : c.soft ? 'AVISO' : 'FALLO'} ${c.name}${c.detail ? ' → ' + c.detail : ''}`);
    console.log('SMOKE_RESULT ' + JSON.stringify({ ok: rep.ok, electron: rep.electron, failed: rep.checks.filter((c) => !c.ok && !c.soft).map((c) => c.name) }));
    code = rep.ok ? 0 : 1;
  } catch (e) { console.log('SMOKE_ERROR ' + (e && e.stack)); code = 2; }
  clearTimeout(watchdog);
  app.exit(code);
}

// Conexiones en segundo plano (actualizador, manifiesto, descargas): SOLO después de aceptar el aviso legal.
function startBackground() {
  if (bgStarted || !consented()) return;
  bgStarted = true;
  initUpdater();
  backgroundBoot();
}

async function backgroundBoot() {
  try {
    const man = await game.refreshRemote();
    emit('remote:updated', { server: remote.server(), urls: remote.urls(), announcement: man.announcement, maintenance: man.maintenance, needsLauncherUpdate: man.needsLauncherUpdate, status: remote.getStatus() });
    // Primera vez y siguientes: con una cuenta elegida se prepara/actualiza todo automáticamente.
    if (settings.get().selectedAccount && !man.maintenance.enabled) await game.update(emit, false);
    emit('media:updated', null);
  } catch (e) { if (e.code !== 'ABORTED') { log.error(e); emit('toast', { kind: 'error', text: friendly(e) }); } }
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('web-contents-created', (_e, c) => c.on('will-attach-webview', (ev) => ev.preventDefault()));
app.on('window-all-closed', () => app.quit());

app.whenReady().then(() => {
  log.init(paths.logs());
  settings.load(paths.userData());
  paths.setRoot(settings.get().installDir);
  store.init(paths.userData());
  remote.loadBundled(paths.appDir());
  legal.load(paths.appDir());
  game.setVersion(app.getVersion());
  game.cleanup(); // por si el launcher se cerró mal y quedó algún pack privado descifrado
  Menu.setApplicationMenu(null);
  registerHandlers();
  createWindow();
  win.webContents.once('did-finish-load', () => { if (SMOKE) return runSmoke(); if (consented()) startBackground(); });
  log.info('Launcher ' + app.getVersion() + ' iniciado');
}).catch((e) => { log.error(e); dialog.showErrorBox('Error al iniciar el launcher', String(e && e.message)); app.quit(); });
