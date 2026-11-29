'use strict';
// "Borrar mis datos": elimina sesiones, ajustes, caché y registros. NO toca la carpeta del juego (mundos, capturas…).
const fs = require('fs');

function wipeLocalData({ paths, store, settings }) {
  store.wipe();
  settings.wipeAll();
  for (const d of [paths.cache(), paths.state(), paths.logs()]) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* en uso */ } }
}
module.exports = { wipeLocalData };
