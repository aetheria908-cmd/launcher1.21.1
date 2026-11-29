'use strict';
// Recuerda tamaño/posición de la ventana y evita abrirla fuera de pantalla (p. ej. si quitaste un monitor).
const DEF = { width: 1180, height: 720 }, MIN = { width: 1000, height: 660 };

function sanitize(saved, areas) {
  const out = { width: DEF.width, height: DEF.height, maximized: false };
  if (!saved || typeof saved !== 'object' || !areas || !areas.length) return out;
  const maxW = Math.max(DEF.width, ...areas.map((a) => a.width)), maxH = Math.max(DEF.height, ...areas.map((a) => a.height));
  const num = (v) => (Number.isFinite(v) ? Math.round(v) : null);
  const w = num(saved.width), h = num(saved.height);
  if (w !== null) out.width = Math.min(Math.max(w, MIN.width), maxW);
  if (h !== null) out.height = Math.min(Math.max(h, MIN.height), maxH);
  const x = num(saved.x), y = num(saved.y);
  if (x !== null && y !== null) {
    const visible = areas.some((a) => Math.min(x + out.width, a.x + a.width) - Math.max(x, a.x) >= 150 && Math.min(y + out.height, a.y + a.height) - Math.max(y, a.y) >= 80);
    if (visible) { out.x = x; out.y = y; }
  }
  out.maximized = !!saved.maximized;
  return out;
}
module.exports = { sanitize, DEF, MIN };
