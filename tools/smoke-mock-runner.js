'use strict';
// Solo para las pruebas: ejecuta main.js en modo --smoke-test con un Electron SIMULADO. Escenario por SCENARIO=ok|nopreload|errors
const fs = require('fs'), os = require('os'), path = require('path'), Module = require('module');
const root = path.join(__dirname, '..'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aeth-smk-')), out = process.env.SMOKE_OUT;
process.argv.push('--smoke-test', '--smoke-out=' + out);
const scenario = process.env.SCENARIO || 'ok';
let finish = null, onConsole = null;
const pngs = { toPNG: () => Buffer.from('PNG') };
const webContents = {
  send() {}, setWindowOpenHandler() {}, toggleDevTools() {}, capturePage: async () => pngs,
  on(ev, cb) { if (ev === 'console-message') onConsole = cb; }, once(ev, cb) { if (ev === 'did-finish-load') finish = cb; },
  executeJavaScript: async (js) => {
    if (js.includes('/*BOOT*/')) return true;
    if (js.includes('/*STATE*/')) return { api: scenario === 'nopreload' ? 'undefined' : 'object', brand: 'AetheriaRPG', consent: true, locked: true };
    if (js.includes('/*INIT*/')) return { srv: '1.21.1', sections: 13, consented: false };
    if (js.includes('/*BADCH*/')) return 'Canal no permitido: canal:inexistente';
    if (js.includes('/*NODE*/')) return { require: 'undefined', process: 'undefined' };
    if (js.includes('/*EVAL*/')) return true;
    if (js.includes('/*ENABLED*/')) return true;
    if (js.includes('/*AFTER*/')) return true;
    return true;
  },
};
class BrowserWindow { constructor() { this.webContents = webContents; } once(ev, cb) { if (ev === 'ready-to-show') cb(); } on() {} loadFile() {} show() {} maximize() {} isMaximized() { return false; } isMinimized() { return false; } isDestroyed() { return false; } getNormalBounds() { return { x: 0, y: 0, width: 1180, height: 720 }; } }
const paths = {};
const electron = {
  app: { requestSingleInstanceLock: () => { throw new Error('en modo smoke no se pide el bloqueo de instancia única'); }, quit() {}, on() {}, whenReady: () => Promise.resolve(), getPath: (n) => paths[n] || tmp, setPath: (k, v) => { paths[k] = v; }, disableHardwareAcceleration() { paths.hw = 'off'; },
    getAppPath: () => root, getVersion: () => '9.9.9', isPackaged: false, exit: (c) => { process.stdout.write('EXIT ' + c + ' hw=' + paths.hw + ' userData=' + (paths.userData && paths.userData.includes('aeth-smoke-')) + '\n'); process.exit(c); } },
  BrowserWindow, ipcMain: { handle() {} }, shell: {}, dialog: {}, Menu: { setApplicationMenu() {} }, screen: { getAllDisplays: () => [{ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }] },
  safeStorage: { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s), decryptString: (b) => b.toString() },
};
const orig = Module._load;
Module._load = function (req, ...rest) { return req === 'electron' ? electron : orig.call(this, req, ...rest); };
require('../src/main/main.js');
setTimeout(() => { if (scenario === 'errors' && onConsole) onConsole({}, 3, 'Uncaught TypeError: x is not a function', 1, 'app.js'); finish(); }, 300);
setTimeout(() => { process.stdout.write('TIMEOUT\n'); process.exit(9); }, 20000);
