'use strict';
// Ejecuta src/main/main.js COMPLETO con un Electron simulado y llama a sus manejadores IPC como lo hace la interfaz.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), Module = require('module');
const ROOT = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aeth-main-'));
const dirs = { appData: path.join(tmp, 'appData'), userData: path.join(tmp, 'userData'), appDir: path.join(tmp, 'app'), downloads: path.join(tmp, 'dl') };
for (const d of Object.values(dirs)) fs.mkdirSync(d, { recursive: true });

// ---- servidor falso (GitHub + optifine.net)
const hits = [];
const manifest = { schemaVersion: 1, server: { address: '127.0.0.1', port: 1, minecraftVersion: '1.21.1', requireOptifine: false }, urls: { discord: 'https://discord.gg/x' }, announcement: { text: 'Hola', level: 'info' },
  resourcepacks: [{ id: 'p1', name: 'Pack Uno', category: 'optional', version: '1', file: 'P1.zip', url: 'http://127.0.0.1:1/P1.zip', sha256: 'a'.repeat(64), size: 10, priority: 0 }], media: {} };
const srv = http.createServer((req, res) => {
  hits.push(req.url);
  const j = (o) => { const b = Buffer.from(JSON.stringify(o)); res.writeHead(200, { 'Content-Length': b.length }); res.end(b); };
  if (req.url === '/manifest.json') return j(manifest);
  if (req.url === '/news.json') return j({ items: [{ id: 'n1', type: 'anuncio', title: 'Hola mundo', summary: 'x', date: '2026-11-01' }] });
  if (req.url === '/downloads') { const b = Buffer.from('<html>sin versiones</html>'); res.writeHead(200, { 'Content-Length': b.length }); return res.end(b); }
  res.writeHead(404).end();
});

// ---- Electron simulado
const handlers = {}, sent = [], opened = [], log = { quit: 0, closed: 0, shown: 0, maximized: 0 };
const webContents = { send: (ch, p) => sent.push([ch, p]), on() {}, once() {}, setWindowOpenHandler() {}, toggleDevTools() {} };
class BrowserWindow {
  constructor(o) { this.opts = o; this.webContents = webContents; BrowserWindow.last = this; }
  once(ev, cb) { if (ev === 'ready-to-show') cb(); } on() {} loadFile() {} show() { log.shown++; } maximize() { log.maximized++; }
  isMaximized() { return false; } isMinimized() { return false; } isDestroyed() { return false; } getNormalBounds() { return { x: 10, y: 20, width: 1300, height: 800 }; }
  minimize() {} unmaximize() {} close() { log.closed++; }
}
const electron = {
  app: { requestSingleInstanceLock: () => true, quit: () => { log.quit++; }, on() {}, whenReady: () => Promise.resolve(), getPath: (n) => dirs[n] || tmp, getAppPath: () => dirs.appDir, getVersion: () => '9.9.9', isPackaged: false },
  BrowserWindow, ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; } },
  shell: { openExternal: async (u) => { opened.push(u); }, openPath: async () => '', showItemInFolder: (f) => { opened.push('reveal:' + f); } },
  dialog: { showOpenDialog: async () => ({ canceled: true }), showErrorBox() {} }, Menu: { setApplicationMenu() {} },
  screen: { getAllDisplays: () => [{ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }] },
  safeStorage: { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from('ENC:' + s), decryptString: (b) => b.toString().slice(4) },
};
const origLoad = Module._load;
const invoke = async (ch, ...a) => { assert.ok(handlers[ch], 'no hay manejador para ' + ch); return handlers[ch]({ sender: webContents }, ...a); };
const ok = async (ch, ...a) => { const r = await invoke(ch, ...a); assert.ok(r.ok, `${ch} falló: ${r.error}`); return r.data; };

test.before(async () => {
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port;
  process.env.AETHERIA_TEST_OPTIFINE_BASE = base;
  fs.mkdirSync(path.join(dirs.appDir, 'config'), { recursive: true });
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'launcher.config.json'), 'utf8'));
  cfg.remote = { manifestUrl: base + '/manifest.json', newsUrl: base + '/news.json', allowedHosts: ['127.0.0.1'] };
  fs.writeFileSync(path.join(dirs.appDir, 'config', 'launcher.config.json'), JSON.stringify(cfg));
  for (const f of ['legal.json', 'changelog.json']) fs.copyFileSync(path.join(ROOT, 'config', f), path.join(dirs.appDir, 'config', f));
  Module._load = function (req, ...rest) { return req === 'electron' ? electron : origLoad.call(this, req, ...rest); };
  const before = { e: process.listeners('uncaughtException'), r: process.listeners('unhandledRejection') };
  require('../src/main/main.js');
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  for (const l of process.listeners('uncaughtException')) if (!before.e.includes(l)) process.removeListener('uncaughtException', l); // no ocultar fallos del runner
  for (const l of process.listeners('unhandledRejection')) if (!before.r.includes(l)) process.removeListener('unhandledRejection', l);
});
test.after(() => { Module._load = origLoad; srv.close(); });

test('arranque: se crea la ventana con los parámetros seguros y se registran todos los manejadores', () => {
  const w = BrowserWindow.last;
  assert.ok(w, 'se creó la ventana'); assert.strictEqual(log.shown, 1);
  const wp = w.opts.webPreferences;
  assert.deepStrictEqual([wp.contextIsolation, wp.nodeIntegration, wp.sandbox, wp.webSecurity], [true, false, true, true]);
  assert.ok(w.opts.frame === false && w.opts.width >= 1000 && w.opts.minHeight === 660);
  const pre = fs.readFileSync(path.join(ROOT, 'src', 'main', 'preload.js'), 'utf8');
  const allowed = [...(/const INVOKE = \[([\s\S]*?)\];/.exec(pre)[1]).matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((c) => c !== 'update:install'); // update:install solo existe en la app instalada
  assert.deepStrictEqual(allowed.filter((c) => !handlers[c]), [], 'canales permitidos sin manejador registrado');
  assert.ok(allowed.length >= 48);
});
test('seguridad IPC: rechaza peticiones que no vienen de la ventana del launcher', async () => {
  const r = await handlers['app:init']({ sender: { otra: true } });
  assert.strictEqual(r.ok, false); assert.match(r.error, /No autorizado/);
});
test('app:init: datos completos para la interfaz', async () => {
  const d = await ok('app:init');
  assert.strictEqual(d.version, '9.9.9'); assert.strictEqual(d.brand.name, 'AetheriaRPG'); assert.strictEqual(d.server.minecraftVersion, '1.21.1');
  assert.strictEqual(d.legal.consented, false); assert.ok(d.legal.doc.sections.length >= 10); assert.ok(Array.isArray(d.changelog) && d.changelog.length);
  assert.ok(d.paths.root && d.paths.game && Array.isArray(d.accounts) && d.auth && d.manifest);
  assert.ok(d.settings.ram && 'consent' in d.settings);
});
test('SIN aceptar el aviso legal: ninguna conexión y no se puede jugar', async () => {
  const h0 = hits.length;
  assert.deepStrictEqual((await ok('news:get')).items, []);
  assert.strictEqual((await ok('server:status')).online, false);
  await ok('manifest:refresh');
  const r = await invoke('game:play', {}); assert.strictEqual(r.ok, false); assert.strictEqual(r.code, 'LEGAL');
  for (const ch of ['game:update', 'game:repair', 'optifine:auto']) assert.strictEqual((await invoke(ch)).code, 'LEGAL', ch);
  assert.strictEqual(hits.length, h0, 'cero peticiones de red antes de aceptar');
});
test('aceptar el aviso: se activa la red y llegan manifiesto, noticias y aviso del administrador', async () => {
  const c = await ok('legal:accept', { avatar: true });
  assert.ok(c.version && c.avatar === true);
  for (let i = 0; i < 40 && !hits.includes('/manifest.json'); i++) await new Promise((r) => setTimeout(r, 25));
  assert.ok(hits.includes('/manifest.json'), 'arranque en segundo plano tras aceptar');
  assert.ok(sent.some((e) => e[0] === 'remote:updated' && e[1].announcement.text === 'Hola'), 'evento remote:updated con el aviso');
  const news = await ok('news:get'); assert.strictEqual(news.items[0].title, 'Hola mundo');
  const init = await ok('app:init'); assert.strictEqual(init.legal.consented, true); assert.strictEqual(init.manifest.announcement.text, 'Hola');
  assert.strictEqual((await ok('legal:set-avatar', false)).avatar, false);
});
test('cuentas: perfil offline, seleccionar, quitar y validaciones', async () => {
  const r = await invoke('auth:offline', 'ab'); assert.strictEqual(r.ok, false); assert.match(r.error, /3 a 16/);
  const l = await ok('auth:offline', 'Tester_01'); assert.strictEqual(l.length, 1); assert.ok(l[0].selected && l[0].type === 'offline');
  await ok('auth:offline', 'Otro_Jugador');
  const sel = await ok('accounts:select', 'offline:tester_01'); assert.ok(sel.find((a) => a.name === 'Tester_01').selected);
  assert.strictEqual((await invoke('accounts:select', 'no-existe')).ok, false);
  const after = await ok('accounts:remove', 'offline:otro_jugador'); assert.strictEqual(after.length, 1);
  assert.strictEqual((await ok('accounts:list')).accounts.length, 1);
  const bin = fs.readFileSync(path.join(dirs.userData, 'accounts.bin'), 'utf8'); assert.ok(bin.startsWith('ENC:'), 'el archivo de sesiones va cifrado');
});
test('Microsoft/Discord sin Client ID: error con código para mostrar el diálogo «Falta configurar»', async () => {
  assert.strictEqual((await invoke('auth:ms:start')).code, 'MS_CLIENT_ID_MISSING');
  assert.strictEqual((await invoke('auth:discord:login')).code, 'DISCORD_CLIENT_ID_MISSING');
  assert.strictEqual((await invoke('auth:discord:logout')).ok, true);
});
test('ajustes: leer, cambiar, rechazar valores peligrosos, restaurar, memoria', async () => {
  const s = await ok('settings:set', { ram: { auto: false, max: 3072 }, hacker: 1 }); assert.strictEqual(s.ram.max, 3072); assert.ok(!('hacker' in s), 'claves desconocidas descartadas');
  assert.strictEqual((await invoke('settings:set', { installDir: 'relativa/ruta' })).ok, false);
  const m = await ok('system:memory'); assert.ok(m.totalMb > 0 && m.maxAllowed >= 1024 && m.auto.max >= 1024);
  const r = await ok('settings:reset'); assert.strictEqual(r.ram.auto, true); assert.ok(r.consent && r.consent.version, 'restaurar no borra el consentimiento');
  assert.strictEqual((await ok('settings:get')).ram.auto, true);
});
test('packs, diagnóstico y capturas', async () => {
  const list = await ok('packs:list'); assert.strictEqual(list[0].id, 'p1'); assert.strictEqual(list[0].installed, false);
  assert.deepStrictEqual(await ok('packs:active'), { exists: false, entries: [] });
  assert.strictEqual((await invoke('packs:priority', 'no-existe', 1)).ok, false);
  const rep = await ok('diag:report'); assert.match(rep, /DIAGNÓSTICO DEL LAUNCHER/); assert.match(rep, /p1: optional/); assert.ok(!rep.includes('ENC:'), 'sin datos de sesión');
  assert.deepStrictEqual(await ok('shots:list'), []);
  const shotsDir = path.join(dirs.appData, 'AetheriaRPG', '.minecraft', 'screenshots'); fs.mkdirSync(shotsDir, { recursive: true }); fs.writeFileSync(path.join(shotsDir, '2026-11-08_10.00.00.png'), 'png');
  const shots = await ok('shots:list'); assert.strictEqual(shots.length, 1); assert.ok(shots[0].url.startsWith('file:'));
  await ok('shots:reveal', '2026-11-08_10.00.00.png'); assert.ok(opened.some((o) => o.startsWith('reveal:')));
  assert.strictEqual((await invoke('shots:reveal', '../../accounts.bin')).ok, false, 'no permite salir de la carpeta de capturas');
});
test('enlaces externos: solo https', async () => {
  await ok('shell:open', 'https://discord.gg/x'); assert.ok(opened.includes('https://discord.gg/x'));
  for (const u of ['http://malo.example', 'javascript:alert(1)', 'file:///C:/Windows/system32/calc.exe', 'ftp://x', 'esto no es url']) assert.strictEqual((await invoke('shell:open', u)).ok, false, u);
});
test('OptiFine: información y búsqueda en Descargas', async () => {
  const i = await ok('optifine:info'); assert.strictEqual(i.mcVersion, '1.21.1'); assert.strictEqual(i.check.available, false); assert.deepStrictEqual(i.installed, []);
  const r = await invoke('optifine:install', 'auto'); assert.strictEqual(r.ok, false); assert.match(r.error, /No encuentro OptiFine_1\.21\.1/);
  await ok('optifine:open'); assert.ok(opened.includes('https://optifine.net/downloads'));
});
test('ventana, carpetas y mantenimiento', async () => {
  for (const ch of ['win:minimize', 'win:maximize', 'game:open-folder', 'game:open-logs', 'game:open-screenshots', 'task:cancel', 'auth:ms:cancel']) await ok(ch);
  assert.strictEqual(await ok('dialog:folder'), null); assert.strictEqual(await ok('dialog:file', 'java'), null);
  assert.ok(await ok('game:clean') >= 0);
  await ok('win:close'); assert.strictEqual(log.closed, 1);
});
test('BORRAR MIS DATOS y REVOCAR desde el manejador real', async () => {
  assert.strictEqual(await ok('legal:wipe'), true);
  assert.strictEqual((await ok('app:init')).legal.consented, false); assert.strictEqual((await ok('accounts:list')).accounts.length, 0);
  await ok('legal:accept', { avatar: false }); assert.ok(!(await invoke('legal:set-avatar', true)).error);
  await ok('legal:revoke'); assert.strictEqual((await ok('settings:get')).consent, null);
  await new Promise((r) => setTimeout(r, 600)); assert.strictEqual(log.quit, 1, 'revocar cierra la aplicación');
});
