'use strict';
// Prueba de humo en Electron REAL (se ejecuta con: electron . --smoke-test). Arranca la interfaz, comprueba preload, IPC,
// aislamiento y cifrado de sesiones, saca capturas y escribe smoke-report.json. No toca los datos del usuario ni usa la red.
const fs = require('fs');
const path = require('path');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, ms, step = 150) {
  const end = Date.now() + ms;
  for (;;) { try { if (await fn()) return true; } catch { /* reintentar */ } if (Date.now() > end) return false; await sleep(step); }
}

async function run({ win, collected, outDir, safeStorage, version }) {
  fs.mkdirSync(outDir, { recursive: true });
  const wc = win.webContents, checks = [];
  const check = (name, ok, detail = '', soft = false) => checks.push({ name, ok: !!ok, detail: String(detail || ''), soft });
  const ev = (js) => wc.executeJavaScript(js, true);
  const shot = async (name) => { try { fs.writeFileSync(path.join(outDir, name), (await wc.capturePage()).toPNG()); } catch (e) { check('captura ' + name, false, e.message, true); } };

  const booted = await waitFor(() => ev("/*BOOT*/ !!document.getElementById('brandName') && document.getElementById('brandName').textContent.length > 0"), 25000);
  check('la interfaz arrancó (el script de la página se ejecutó)', booted);
  if (booted) {
    const st = await ev("/*STATE*/ ({ api: typeof window.api, brand: document.getElementById('brandName').textContent, consent: !!document.querySelector('.consent'), locked: document.querySelectorAll('.consent') && document.querySelectorAll('.mhead button').length === 0 })");
    check('el preload expone window.api', st.api === 'object', st.api);
    check('el aviso legal bloqueante está visible (sin botón de cerrar)', st.consent && st.locked);
    const init = await ev("/*INIT*/ window.api.invoke('app:init').then((d) => ({ srv: d.server.minecraftVersion, sections: d.legal.doc.sections.length, consented: d.legal.consented }))");
    check('IPC real: app:init responde con la configuración', init && init.srv === '1.21.1' && init.sections >= 10, JSON.stringify(init));
    check('el consentimiento empieza sin aceptar (instalación limpia)', init && init.consented === false);
    const bad = await ev("/*BADCH*/ window.api.invoke('canal:inexistente').then(() => 'permitido', (e) => String(e.message))");
    check('el preload bloquea canales no permitidos', /no permitido/i.test(bad), bad);
    const node = await ev("/*NODE*/ ({ require: typeof require, process: typeof process })");
    check('la interfaz NO tiene acceso a Node (aislamiento)', node.require === 'undefined' && node.process === 'undefined', JSON.stringify(node));
    const evalBlocked = await ev("/*EVAL*/ (() => { try { eval('1'); return false; } catch (e) { return true; } })()").catch(() => true);
    check('la política de seguridad (CSP) bloquea eval()', evalBlocked, '', true);
    let enc = false; try { enc = safeStorage.isEncryptionAvailable(); } catch { /* no disponible */ }
    check('el cifrado de sesiones de Windows (safeStorage) está disponible', enc);
    await shot('01-aviso-legal.png');
    await ev("/*CHECKS*/ (document.getElementById('c1').click(), document.getElementById('c2').click(), true)");
    const enabled = await ev("/*ENABLED*/ !document.querySelector('.consent .btn.primary').disabled");
    check('al marcar las 2 casillas obligatorias se habilita «Aceptar»', enabled);
    await ev("/*ACCEPT*/ (document.querySelector('.consent .btn.primary').click(), true)");
    const after = await waitFor(() => ev("/*AFTER*/ !!document.querySelector('.wiz') || document.querySelectorAll('#newsGrid .ncard').length > 0"), 15000);
    check('tras aceptar aparece el asistente de bienvenida', after);
    await sleep(600); await shot('02-pantalla-principal.png');
  }
  check('sin errores de consola/preload/render en la interfaz', collected.errors.length === 0, collected.errors.slice(0, 5).join(' | '));
  const failed = checks.filter((c) => !c.ok && !c.soft);
  const report = { ok: failed.length === 0, version, electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node, platform: process.platform + ' ' + process.arch, checks, errors: collected.errors.slice(0, 30) };
  fs.writeFileSync(path.join(outDir, 'smoke-report.json'), JSON.stringify(report, null, 2));
  return report;
}
module.exports = { run };
