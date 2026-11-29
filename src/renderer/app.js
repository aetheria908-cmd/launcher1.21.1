'use strict';
// Interfaz del launcher. Todo el texto remoto (noticias, packs) se inserta con textContent: nunca como HTML.
// OJO: contextBridge define window.api como propiedad NO reconfigurable; por eso aquí se llama "bridge".
const bridge = window.api;
const $ = (s, r = document) => r.querySelector(s);
const S = { stepIdx: -1, packStat: null, closeCurrent: null, init: null, settings: null, task: { busy: false, kind: '' }, game: 'idle', news: [], srv: null, media: null, mem: null, upd: null };
const audio = $('#music');

function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) { if (kid == null || kid === false) continue; e.append(kid.nodeType ? kid : document.createTextNode(String(kid))); }
  return e;
}
const setIcon = (el, name) => { el.innerHTML = '<svg class="i"><use href="#i-' + name + '"/></svg>'; }; // solo nombres fijos del código
const fmtB = (n) => { const u = ['B', 'KB', 'MB', 'GB']; let i = 0; while (n >= 1024 && i < 3) { n /= 1024; i++; } return n.toFixed(i ? 1 : 0) + ' ' + u[i]; };
const fmtT = (s) => (s == null ? '' : s >= 3600 ? Math.round(s / 3600) + ' h' : s >= 60 ? Math.round(s / 60) + ' min' : Math.ceil(s) + ' s');
const fmtD = (d) => { const t = Date.parse(d); return isNaN(t) ? (d || '') : new Date(t).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }); };

const fmtDur = (s) => { s = Math.round(s || 0); const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60); return hh ? `${hh} h ${mm} min` : mm ? `${mm} min` : s ? `${s} s` : '0 min'; };
const fmtDT = (t) => new Date(t).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function toast(text, kind = 'info', ms = 7000) {
  const t = h('div', { class: 'toast ' + kind, text });
  $('#toasts').append(t);
  setTimeout(() => t.remove(), ms);
}
async function call(ch, ...a) {
  try { return await bridge.invoke(ch, ...a); } catch (e) {
    if (/_CLIENT_ID_MISSING$/.test(e.code || '')) showNeedsSetup(e.code.startsWith('DISCORD') ? 'Discord' : 'Microsoft');
    else if (!/cancelada/i.test(e.message)) toast(e.message, 'error', 10000);
    throw e;
  }
}
const quiet = (p) => p.catch(() => {});

/* ---------- Modales ---------- */
function modal(title, body, { small = false, onClose, tabs, locked = false } = {}) {
  if (S.locked) return { close() {}, el: null }; // el aviso legal no puede ser reemplazado por otra ventana
  closeModal();
  const close = () => { closeModal(); onClose && onClose(); };
  const x = h('button', { onclick: close, 'aria-label': 'Cerrar' }); setIcon(x, 'close');
  const m = h('div', { class: 'modal' + (small ? ' sm' : '') }, h('div', { class: 'mhead' }, h('h3', { text: title }), locked ? null : x), tabs || null, body);
  const o = h('div', { class: 'overlay', onmousedown: (e) => { if (e.target === o && !locked) close(); } }, m);
  $('#modalRoot').append(o);
  S.closeCurrent = locked ? null : close; S.locked = locked;
  return { close, el: m };
}
function closeModal() { $('#modalRoot').replaceChildren(); S.closeCurrent = null; S.locked = false; }

function showNeedsSetup(kind) {
  const steps = kind === 'Discord'
    ? ['Entra en discord.com/developers/applications y abre la aplicación de tu servidor (la misma que usa tu web).', 'OAuth2 → Redirects: añade http://127.0.0.1:53682/callback y activa "Public Client".', 'Copia el Client ID y pégalo en manifest/manifest.base.json → "discordClientId" (en GitHub, con el lápiz).']
    : ['Entra en portal.azure.com → Registros de aplicaciones → Nuevo registro (solo cuentas personales de Microsoft).', 'En Autenticación activa "Permitir flujos de cliente público" y copia el Id. de aplicación (cliente).', 'Pídele a Mojang que apruebe la aplicación en aka.ms/AppRegInfo (puede tardar días) y pega el ID en manifest/manifest.base.json → "microsoftClientId".'];
  modal('Falta configurar ' + kind, h('div', { class: 'mbody' },
    h('p', { text: 'Este launcher aún no tiene el identificador (Client ID) de ' + kind + '. Lo configura el administrador una sola vez y se aplica a todos los jugadores sin reinstalar nada.' }),
    h('h4', { class: 'grp', text: 'Pasos del administrador' }), h('ol', { style: 'padding-left:20px;line-height:1.7' }, steps.map((t) => h('li', { text: t }))),
    h('div', { class: 'note', text: 'Mientras tanto puedes jugar con un perfil offline (Cuentas → Sin cuenta Premium).' }),
    h('div', { class: 'item' }, h('div', { class: 'grow' }), h('button', { class: 'btn primary', text: 'Abrir guía paso a paso', onclick: () => openUrl(S.init.urls.guide) }))), { small: true });
}
async function showDiag() {
  const text = await call('diag:report');
  const pre = h('pre', { class: 'log', style: 'max-height:380px', text });
  modal('Diagnóstico', h('div', { class: 'mbody' }, h('p', { class: 'muted', text: 'Copia este informe y pégalo al pedir ayuda. No contiene contraseñas ni claves.' }), pre,
    h('div', { class: 'item' }, h('div', { class: 'grow' }), h('button', { class: 'btn primary', text: 'Copiar informe', onclick: async (e) => { try { await navigator.clipboard.writeText(text); e.target.textContent = 'Copiado'; } catch { const r = document.createRange(); r.selectNodeContents(pre); getSelection().removeAllRanges(); getSelection().addRange(r); toast('Selecciona y copia con Ctrl+C', 'warn'); } } }))));
}
async function refreshBlocked() {
  let list = [];
  try { list = await bridge.invoke('packs:list'); } catch { /* sin datos */ }
  S.blocked = list.filter((p) => p.blocked && p.category === 'required').map((p) => p.name);
  const use = list.filter((p) => !p.blocked && (p.category === 'required' || p.enabled));
  S.packStat = { total: use.length, ready: use.filter((p) => p.installed && !p.corrupt && !p.outdated).length, blocked: S.blocked.length, corrupt: list.filter((p) => p.corrupt).length };
  renderBanners(); renderPackStatus();
}
function renderPackStatus() {
  const el = $('#packStatus'); el.replaceChildren();
  const p = S.packStat; if (!p || (!p.total && !p.blocked)) return;
  const parts = [h('b', { text: 'Texture Packs: ' }), p.ready === p.total ? h('span', { class: 'ok', text: p.ready + (p.ready === 1 ? ' listo' : ' listos') }) : h('span', { class: 'warn', text: p.ready + ' de ' + p.total + (p.total === 1 ? ' listo' : ' listos') + ' (se descargan al jugar)' })];
  if (p.blocked) parts.push(h('span', { class: 'warn', text: ' · ' + p.blocked + ' requiere OptiFine' }));
  if (p.corrupt) parts.push(h('span', { class: 'warn', text: ' · ' + p.corrupt + ' dañado(s)' }));
  const lc = S.settings.stats && S.settings.stats.lastCheck;
  el.append(h('div', {}, ...parts));
  if (lc) el.append(h('div', { class: lc.ok ? 'ok' : 'warn', text: lc.ok ? `✔ Última sesión: ${lc.loaded.length} packs cargados en Minecraft` : `⚠ Última sesión: Minecraft no cargó ${lc.missing.join(', ')}` }));
}

/* ---------- Novedades de la versión ---------- */
function showChangelog(only) {
  const list = (S.init.changelog || []).filter((c) => !only || c.version === only.version);
  modal(only ? 'Novedades de la versión ' + only.version : 'Novedades', h('div', { class: 'mbody' }, list.length ? list.map((c) => h('div', {}, h('h4', { class: 'grp', text: 'Versión ' + c.version }), h('ul', { class: 'lul' }, c.items.map((i) => h('li', { text: i }))))) : h('p', { class: 'muted', text: 'Sin novedades registradas.' })));
}

/* ---------- Aviso legal y permisos ---------- */
const legalFill = (t) => { const d = S.init.legal.doc; return String(t).replace(/\{entity\}/g, d.entity).replace(/\{discord\}/g, S.init.urls.discord || '').replace(/\{version\}/g, d.version); };
const legalSections = (doc) => doc.sections.map((sec) => h('div', { class: 'lsec' }, h('h4', { class: 'grp', text: sec.title }), h('ul', { class: 'lul' }, sec.items.map((i) => h('li', { text: legalFill(i) })))));
function showLegalDoc() { const d = S.init.legal.doc; modal(d.title, h('div', { class: 'mbody' }, h('p', { class: 'muted', text: 'Versión ' + d.version }), ...legalSections(d))); }
function confirmModal(title, text, okLabel) {
  return new Promise((resolve) => {
    let done = false; const fin = (v) => { if (!done) { done = true; closeModal(); resolve(v); } };
    modal(title, h('div', { class: 'mbody' }, h('p', { text }), h('div', { class: 'item' }, h('div', { class: 'grow' }), h('button', { class: 'btn', text: 'Cancelar', onclick: () => fin(false) }), h('button', { class: 'btn danger', text: okLabel, onclick: () => fin(true) }))), { small: true, onClose: () => fin(false) });
  });
}
function showConsent() {
  return new Promise((resolve) => {
    const doc = S.init.legal.doc;
    const c1 = h('input', { type: 'checkbox', id: 'c1' }), c2 = h('input', { type: 'checkbox', id: 'c2' }), c3 = h('input', { type: 'checkbox', id: 'c3' });
    const ok = h('button', { class: 'btn primary', text: 'Aceptar y continuar', disabled: true, onclick: async () => { try { S.settings.consent = await call('legal:accept', { avatar: c3.checked }); S.init.legal.consented = true; closeModal(); renderAccount(); resolve(); } catch { /* notificado */ } } });
    const sync = () => { ok.disabled = !(c1.checked && c2.checked); }; c1.onchange = sync; c2.onchange = sync;
    modal(doc.title, h('div', { class: 'mbody consent' },
      h('p', { class: 'lead', text: 'Antes de empezar, esto es lo que hace este launcher y qué permisos necesita:' }),
      h('ul', { class: 'lul' }, doc.summary.map((s) => h('li', { text: s }))),
      h('details', { class: 'ldet' }, h('summary', { text: 'Leer el aviso completo (términos y privacidad)' }), ...legalSections(doc)),
      h('div', { class: 'cfoot' },
        h('label', { class: 'chk' }, c1, h('span', { text: 'He leído y acepto los Términos de uso y la Política de privacidad.' })),
        h('label', { class: 'chk' }, c2, h('span', { text: 'Tengo la edad mínima requerida en mi país o cuento con el permiso de mi madre, padre o tutor.' })),
        h('label', { class: 'chk opt' }, c3, h('span', { text: '(Opcional) Mostrar mi avatar de Minecraft: se consulta a mc-heads.net con mi UUID.' })),
        h('div', { class: 'item' }, h('button', { class: 'btn danger', text: 'No acepto (salir)', onclick: () => bridge.invoke('win:close') }), h('div', { class: 'grow' }), ok))), { locked: true });
  });
}

/* ---------- Asistente de bienvenida ---------- */
function showWelcome() {
  const inp = h('input', { class: 'in', type: 'text', placeholder: 'Tu nombre en Minecraft', maxlength: 16 });
  const finish = async () => { await quiet(saveSettings({ onboarded: true })); };
  const go = async () => { try { S.init.accounts = await call('auth:offline', inp.value); await finish(); closeModal(); renderAccount(); renderPlay(); toast('Perfil creado. Descargando todo lo necesario…', 'ok'); afterAccount(); } catch { /* notificado */ } };
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  const card = (n, title, ...kids) => h('div', { class: 'wcard' }, h('div', { class: 'wnum', text: n }), h('div', { class: 'wbody' }, h('h4', { text: title }), ...kids));
  modal('Bienvenido a ' + S.init.brand.name, h('div', { class: 'mbody wiz' },
    h('p', { class: 'lead', text: 'Vamos a dejarlo todo listo en un momento. Después solo tendrás que pulsar JUGAR.' }),
    card('1', 'Elige cómo entrar', h('div', { class: 'wrow' }, h('button', { class: 'btn primary', text: 'Cuenta de Minecraft (Microsoft)', onclick: async () => { await finish(); startMicrosoft(); } }), h('span', { class: 'wsep', text: 'o sin cuenta premium' }), inp, h('button', { class: 'btn', text: 'Usar este nombre', onclick: go })),
      h('p', { style: 'margin-top:8px', text: 'El perfil con nombre solo funciona en servidores que lo permiten.' })),
    card('2', 'Vincula Discord (opcional)', h('div', { class: 'wrow' }, h('button', { class: 'btn', text: 'Iniciar sesión con Discord', onclick: async () => { try { S.init.discord = await call('auth:discord:login'); renderAccount(); toast('Discord vinculado', 'ok'); } catch { /* notificado */ } } }))),
    card('3', 'Descarga automática', h('p', { text: 'El launcher descargará Minecraft ' + S.init.server.minecraftVersion + ', Java' + (S.init.server.requireOptifine ? ', OptiFine' : '') + ' y los Texture Packs del servidor. Tarda unos minutos solo la primera vez.' })),
    h('div', { class: 'item' }, h('div', { class: 'grow' }), h('button', { class: 'btn', text: 'Más tarde', onclick: async () => { await finish(); closeModal(); } }))));
}

/* ---------- Capturas de pantalla ---------- */
async function showShots() {
  const list = await call('shots:list');
  let shown = 24;
  const grid = h('div', { class: 'shots' }), more = h('button', { class: 'btn', text: 'Cargar más' });
  const draw = () => {
    grid.replaceChildren(...list.slice(0, shown).map((s) => h('figure', { class: 'shot', title: s.name, onclick: () => showShot(s) }, h('img', { src: s.url, loading: 'lazy', decoding: 'async', alt: '' }), h('figcaption', { text: fmtDT(s.mtime) }))));
    more.classList.toggle('hidden', shown >= list.length);
  };
  more.onclick = () => { shown += 24; draw(); }; draw();
  modal('Capturas de pantalla', h('div', { class: 'mbody' },
    h('div', { class: 'item', style: 'margin-bottom:12px' }, h('div', { class: 'grow' }, h('b', { text: list.length + ' capturas' }), h('small', { text: 'Se hacen con F2 dentro del juego' })), h('button', { class: 'btn', text: 'Abrir carpeta', onclick: () => bridge.invoke('game:open-screenshots') })),
    list.length ? grid : h('p', { class: 'muted', text: 'Aún no tienes capturas. Pulsa F2 mientras juegas.' }), h('div', { style: 'text-align:center;margin-top:12px' }, more)));
}
function showShot(s) {
  modal(s.name, h('div', { class: 'mbody' }, h('img', { class: 'bigshot', src: s.url, alt: '' }), h('div', { class: 'item' }, h('small', { class: 'grow', text: fmtDT(s.mtime) + ' · ' + fmtB(s.size) }), h('button', { class: 'btn', text: 'Mostrar en la carpeta', onclick: () => quiet(bridge.invoke('shots:reveal', s.name)) }), h('button', { class: 'btn', text: 'Volver', onclick: showShots }))));
}

/* ---------- Atajos de teclado ---------- */
async function refreshAll() {
  try { await bridge.invoke('manifest:refresh'); loadNews(); refreshStatus(); refreshBlocked(); toast('Información actualizada', 'ok', 2500); } catch (e) { toast('No se pudo actualizar: ' + e.message, 'warn'); }
}
function wireKeys() {
  document.addEventListener('keydown', (e) => {
    if (S.locked) return; // con el aviso legal abierto no hay atajos
    const open = $('#modalRoot').children.length > 0;
    if (e.key === 'Escape' && open) { e.preventDefault(); (S.closeCurrent || closeModal)(); return; }
    const tag = (document.activeElement || {}).tagName;
    if (e.key === 'Enter' && !open && (!tag || tag === 'BODY') && !$('#playBtn').disabled) { onPlay({}); return; }
    if (e.key === 'F5') { e.preventDefault(); refreshAll(); return; }
    if (e.ctrlKey && e.key === ',') { e.preventDefault(); showSettings(); return; }
    if (e.ctrlKey && (e.key === '+' || e.key === '=')) { e.preventDefault(); changeScale(0.05); return; }
    if (e.ctrlKey && (e.key === '-' || e.key === '_')) { e.preventDefault(); changeScale(-0.05); return; }
    if (e.ctrlKey && e.key === '0') { e.preventDefault(); changeScale(0); }
  });
}

/* ---------- Música: pistas del servidor si existen; si no, ambiente original generado ---------- */
const hasTracks = () => !!(S.media && S.media.tracks.length);
const musicPlaying = () => (hasTracks() ? !audio.paused : window.Ambient.playing);
function applyVolume() {
  const a = S.settings.audio, vol = Number.isFinite(a.volume) ? Math.min(1, Math.max(0, a.volume)) : 0.4;
  audio.volume = vol; audio.muted = !!a.muted; window.Ambient.setVolume(vol); window.Ambient.setMuted(!!a.muted);
  $('#mVol').value = Math.round(vol * 100); setIcon($('#mMute'), a.muted ? 'mute' : 'vol');
}
function syncMusicBtn() { setIcon($('#mPlay'), musicPlaying() ? 'pause' : 'play'); }
function musicStart() { if (hasTracks()) { window.Ambient.stop(); audio.play().catch(() => {}); } else window.Ambient.start(); syncMusicBtn(); }
function musicStop() { audio.pause(); window.Ambient.stop(); syncMusicBtn(); }
async function setMusic(on) { if (on) musicStart(); else musicStop(); await quiet(saveSettings({ audio: { music: on } })); }
const saveSettings = async (patch) => { S.settings = await call('settings:set', patch); return S.settings; };

/* ---------- Partículas de fondo (ligeras; se apagan con "efectos visuales" desactivados) ---------- */
function startParticles() {
  const c = $('#particles'), x = c.getContext('2d'); let w = 0, hh = 0; const P = [];
  const size = () => { w = c.width = innerWidth; hh = c.height = innerHeight; };
  addEventListener('resize', size); size();
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return; // respeta «reducir animaciones» de Windows
  const mk = () => ({ x: Math.random() * w, y: Math.random() * hh, r: Math.random() * 1.7 + 0.5, v: Math.random() * 0.22 + 0.05, a: Math.random() * 6.28, hue: [268, 284, 192, 44][(Math.random() * 4) | 0] });
  for (let i = 0; i < 44; i++) P.push(mk());
  let last = 0;
  const frame = (t) => {
    requestAnimationFrame(frame);
    if (document.hidden || document.body.classList.contains('no-fx') || t - last < 33) return;
    last = t; x.clearRect(0, 0, w, hh);
    for (const p of P) {
      p.y -= p.v; p.a += 0.012; p.x += Math.sin(p.a) * 0.18;
      if (p.y < -6) { p.y = hh + 6; p.x = Math.random() * w; }
      x.beginPath(); x.fillStyle = `hsla(${p.hue},90%,72%,${0.22 + 0.22 * Math.sin(p.a * 3)})`; x.shadowBlur = 10; x.shadowColor = `hsla(${p.hue},95%,65%,.9)`;
      x.arc(p.x, p.y, p.r, 0, 6.283); x.fill();
    }
  };
  requestAnimationFrame(frame);
}

/* ---------- Arranque ---------- */
async function boot() {
  wireStatic(); startParticles();
  const i = await call('app:init');
  S.init = i; S.settings = i.settings;
  applyBrand(); applySettingsFx(); renderAccount(); renderServer(i.server); renderBanners(); renderPlay(); syncMusicBtn();
  $('#verTag').textContent = 'v' + i.version;
  bridge.on('task:progress', onProgress);
  bridge.on('task:state', (s) => { S.task = s; S.stepIdx = -1; renderSteps(); renderPlay(); });
  bridge.on('game:state', (s) => { const was = S.game; S.game = s.state; renderPlay(); if (s.state === 'running' && S.settings.closeOnPlay) bridge.invoke('win:minimize'); if (s.state === 'idle' && was === 'running') bridge.invoke('settings:get').then((st) => { S.settings = st; renderPackStatus(); }).catch(() => {}); });
  bridge.on('game:crash', onCrash);
  bridge.on('toast', (t) => toast(t.text, t.kind));
  bridge.on('remote:updated', (r) => { S.init.server = r.server; S.init.urls = r.urls; S.init.manifest = { ...S.init.manifest, announcement: r.announcement, maintenance: r.maintenance, needsLauncherUpdate: r.needsLauncherUpdate, status: r.status }; renderServer(r.server); renderBanners(); refreshBlocked(); loadNews(); loadMedia(); });
  bridge.on('media:updated', loadMedia);
  bridge.on('update:state', onUpdate);
  await loadMedia(); wireKeys();
  if (!i.legal.consented) await showConsent(); // bloquea hasta aceptar: antes no hay ninguna conexión
  loadNews(); refreshBlocked();
  if (!S.settings.onboarded) { if (i.accounts.length) quiet(saveSettings({ onboarded: true })); else showWelcome(); }
  if (S.settings.lastSeenVersion !== i.version) { // tras actualizar: una sola vez
    const entry = (i.changelog || []).find((c) => c.version === i.version);
    if (S.settings.lastSeenVersion && entry && !$('#modalRoot').children.length) showChangelog(entry);
    quiet(saveSettings({ lastSeenVersion: i.version }));
  }
  if (S.settings.audio.music) musicStart();
  // Algunos equipos bloquean el audio hasta el primer clic: se desbloquea solo.
  document.addEventListener('pointerdown', () => { if (S.settings.audio.music && !musicPlaying()) musicStart(); else if (window.Ambient.ctx) window.Ambient.ctx.resume(); }, { once: true });
  refreshStatus(); setInterval(refreshStatus, 30000);
}

function wireStatic() {
  for (const b of document.querySelectorAll('[data-open]')) b.addEventListener('click', () => openUrl(S.init && S.init.urls[b.dataset.open]));
  $('#wMin').onclick = () => bridge.invoke('win:minimize'); $('#wMax').onclick = () => bridge.invoke('win:maximize'); $('#wClose').onclick = () => bridge.invoke('win:close');
  for (const id of ['#tbNews', '#navNews', '#allNews']) $(id).onclick = showNewsList;
  for (const id of ['#tbCredits', '#navInfo']) $(id).onclick = showInfo;
  $('#navSettings').onclick = () => showSettings(); $('#navShots').onclick = showShots;
  $('#accBtn').onclick = showAccounts; $('#dcBtn').onclick = showAccounts;
  $('#playBtn').onclick = () => onPlay({});
  $('#testBtn').onclick = () => onPlay({ test: true });
  $('#cancelBtn').onclick = () => { quiet(bridge.invoke('task:cancel')); };
  $('#updChip').onclick = () => { if (S.upd && S.upd.state === 'ready') bridge.invoke('update:install'); };
  $('#mPlay').onclick = () => setMusic(!musicPlaying());
  $('#mMute').onclick = () => { saveSettings({ audio: { muted: !S.settings.audio.muted } }).then(applyVolume); };
  $('#mVol').oninput = (e) => { S.settings.audio.volume = e.target.value / 100; applyVolume(); };
  $('#mVol').onchange = (e) => quiet(saveSettings({ audio: { volume: e.target.value / 100 } }));
  setIcon($('#mPlay'), 'play'); setIcon($('#mMute'), 'vol');
}
function openUrl(u) { if (u) quiet(bridge.invoke('shell:open', u)); else toast('Esta dirección aún no está configurada.', 'warn'); }

function applyBrand() {
  const b = S.init.brand;
  $('#brandName').textContent = b.name; $('#brandTag').textContent = b.tagline; document.title = b.name + ' Launcher';
}
const reducedMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
function applyUi() { if (bridge.setZoom) bridge.setZoom((S.settings.ui && S.settings.ui.scale) || 1); }
function applySettingsFx() { document.body.classList.toggle('no-fx', !S.settings.media.effects || reducedMotion()); applyUi(); applyVolume(); }
async function changeScale(delta) {
  const cur = (S.settings.ui && S.settings.ui.scale) || 1, next = delta === 0 ? 1 : Math.min(1.3, Math.max(0.8, Math.round((cur + delta) * 100) / 100));
  if (next === cur) return;
  await quiet(saveSettings({ ui: { scale: next } })); applyUi(); toast('Tamaño de la interfaz: ' + Math.round(next * 100) + ' %', 'info', 1800);
}

/* ---------- Cuentas ---------- */
function renderAccount() {
  const sel = S.init.accounts.find((a) => a.selected);
  $('#accName').textContent = sel ? sel.name : 'Sin cuenta';
  $('#accType').textContent = sel ? (sel.type === 'microsoft' ? 'Microsoft · Premium' : 'Perfil offline') : 'Pulsa para elegir';
  const av = $('#accAvatar');
  const avatarOk = !!(S.settings.consent && S.settings.consent.avatar);
  if (sel && sel.type === 'microsoft' && avatarOk) { av.onerror = () => av.removeAttribute('src'); av.src = 'https://mc-heads.net/avatar/' + sel.uuid + '/64'; } else av.removeAttribute('src');
  const d = S.init.discord;
  $('#dcName').textContent = d ? d.username : 'Vincular Discord';
  $('#dcSub').textContent = d ? (d.member === true ? 'Miembro de la comunidad' : d.member === false ? 'Vinculada · no eres miembro' : 'Cuenta vinculada') : 'Opcional';
  const da = $('#dcAvatar'); da.classList.toggle('hidden', !(d && d.avatar)); $('#dcPh').classList.toggle('hidden', !!(d && d.avatar)); if (d && d.avatar) da.src = d.avatar;
}

function showAccounts() {
  const body = h('div', { class: 'mbody' });
  const draw = () => {
    body.replaceChildren();
    const accs = S.init.accounts, d = S.init.discord;
    body.append(h('h4', { class: 'grp', text: 'Discord (comunidad)' }));
    if (d) body.append(h('div', { class: 'item' }, d.avatar ? h('img', { class: 'avatar sm', style: 'position:static;width:30px;height:30px;border-radius:50%', src: d.avatar, alt: '' }) : null, h('div', { class: 'grow' }, h('b', { text: d.username }), h('small', { text: d.member === true ? 'Miembro verificado de la comunidad' : d.member === false ? 'No eres miembro del servidor de Discord' : 'Cuenta vinculada' })), h('button', { class: 'btn', text: 'Cerrar sesión', onclick: async () => { await call('auth:discord:logout'); S.init.discord = null; renderAccount(); draw(); } })));
    else body.append(h('div', { class: 'item' }, h('div', { class: 'grow' }, h('b', { text: 'Sin vincular' }), h('small', { text: 'Identifica tu cuenta de la comunidad. No sustituye a tu cuenta de Minecraft.' })),
      h('button', { class: 'btn primary', text: 'Iniciar sesión con Discord', onclick: async (e) => { e.target.disabled = true; try { S.init.discord = await call('auth:discord:login'); renderAccount(); toast('Discord vinculado', 'ok'); } catch { /* ya notificado */ } draw(); } })));

    body.append(h('h4', { class: 'grp', text: 'Minecraft Premium (Microsoft)' }));
    for (const a of accs.filter((x) => x.type === 'microsoft')) body.append(accItem(a, draw));
    body.append(h('div', { class: 'item' }, h('div', { class: 'grow' }, h('small', { text: 'Inicio de sesión oficial de Microsoft. Nunca ves ni guardamos tu contraseña.' })),
      h('button', { class: 'btn primary', text: 'Iniciar sesión con Microsoft', onclick: () => startMicrosoft(draw) })));

    body.append(h('h4', { class: 'grp', text: 'Sin cuenta Premium (perfil offline)' }));
    for (const a of accs.filter((x) => x.type === 'offline')) body.append(accItem(a, draw));
    const inp = h('input', { class: 'in', type: 'text', placeholder: 'Nombre (3–16: letras, números, _)', maxlength: 16 });
    const create = async () => { try { S.init.accounts = await call('auth:offline', inp.value); renderAccount(); renderPlay(); draw(); afterAccount(); } catch { /* notificado */ } };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') create(); });
    body.append(h('div', { class: 'item' }, inp, h('div', { class: 'grow' }), h('button', { class: 'btn', text: 'Crear perfil', onclick: create })));
    body.append(h('div', { class: 'note', text: 'Un perfil offline no es una cuenta premium. Solo funciona en servidores configurados expresamente en modo offline (online-mode=false). Los servidores con autenticación oficial lo rechazarán. Para probar el juego y los Texture Packs usa el "Modo prueba".' }));
  };
  draw();
  modal('Cuentas', body);
}
function accItem(a, draw) {
  return h('div', { class: 'item' + (a.selected ? ' sel' : '') },
    h('div', { class: 'grow' }, h('b', { text: a.name }), h('small', { text: a.type === 'microsoft' ? 'Premium · ' + a.uuid.slice(0, 8) : 'Offline' })),
    a.selected ? h('span', { class: 'badge ok', text: 'EN USO' }) : h('button', { class: 'btn', text: 'Usar', onclick: async () => { S.init.accounts = await call('accounts:select', a.id); renderAccount(); renderPlay(); draw(); } }),
    h('button', { class: 'btn danger', text: 'Quitar', onclick: async () => { S.init.accounts = await call('accounts:remove', a.id); renderAccount(); renderPlay(); draw(); } }));
}
async function startMicrosoft() {
  const box = h('div', { class: 'mbody' }, h('p', { text: 'Abrimos la página oficial de Microsoft en tu navegador. Introduce este código allí para autorizar:' }), h('div', { class: 'code', text: '…' }), h('p', { class: 'muted', text: 'Esperando a que inicies sesión…' }), h('button', { class: 'btn danger', text: 'Cancelar', onclick: () => { quiet(bridge.invoke('auth:ms:cancel')); closeModal(); showAccounts(); } }));
  const off = bridge.on('ms:code', (c) => { $('.code', box).textContent = c.userCode; });
  modal('Microsoft', box, { small: true, onClose: () => quiet(bridge.invoke('auth:ms:cancel')) });
  try { S.init.accounts = await call('auth:ms:start'); renderAccount(); renderPlay(); toast('Cuenta Microsoft vinculada', 'ok'); afterAccount(); } catch (e) {
    off();
    if (/_CLIENT_ID_MISSING$/.test(e.code || '')) return; // ya se muestra el diálogo "Falta configurar"
  }
  off(); closeModal(); showAccounts();
}
function afterAccount() { quiet(saveSettings({ onboarded: true })); if (S.init.accounts.length === 1 && !S.task.busy) quiet(bridge.invoke('game:update')); }

/* ---------- Servidor, banners, jugar ---------- */
function renderServer(s) {
  $('#srvAddr').textContent = s.address + (s.port !== 25565 ? ':' + s.port : '');
  $('#srvVer').textContent = s.minecraftVersion;
  refreshStatus();
}
async function refreshStatus() {
  try {
    const r = await bridge.invoke('server:status'); S.srv = r;
    $('#srvDot').className = 'dot ' + (r.online ? 'on' : 'off');
    $('#srvState').textContent = r.online ? 'En línea' : 'Sin respuesta';
    $('#srvPing').textContent = r.online && r.latency != null ? r.latency + ' ms' : '';
    $('#srvPlayers').textContent = r.online && r.players ? r.players.online + ' / ' + r.players.max : '—';
    $('#srvPlayers').title = r.online && r.players && r.players.sample && r.players.sample.length ? 'Conectados: ' + r.players.sample.join(', ') + (r.players.online > r.players.sample.length ? '…' : '') : '';
  } catch { /* sin datos: no se inventa nada */ }
}
const annId = (a) => a.id || ('t' + [...a.text].reduce((h, c) => ((h << 5) - h + c.charCodeAt(0)) | 0, 7));
function renderBanners() {
  const b = $('#banners'); b.replaceChildren();
  const m = S.init.manifest;
  const an = m.announcement;
  if (an && an.text && !(an.until && Date.parse(an.until) < Date.now()) && !(S.settings.dismissedAnnouncements || []).includes(annId(an))) {
    const x = h('button', { class: 'linkbtn', title: 'Cerrar aviso', 'aria-label': 'Cerrar aviso', style: 'color:inherit', onclick: async () => { await quiet(saveSettings({ dismissedAnnouncements: [...(S.settings.dismissedAnnouncements || []), annId(an)].slice(-30) })); renderBanners(); } }); setIcon(x, 'close');
    b.append(h('div', { class: 'banner ann ' + (an.level === 'bad' ? 'bad' : an.level === 'warn' ? 'warn' : 'info') }, h('span', { class: 'grow', text: an.text }), an.url ? h('button', { class: 'btn', text: 'Ver más', onclick: () => openUrl(an.url) }) : null, x));
  }
  if (m.maintenance && m.maintenance.enabled) b.append(h('div', { class: 'banner warn', text: 'Mantenimiento: ' + (m.maintenance.message || 'el servidor no está disponible temporalmente.') }));
  if (S.blocked && S.blocked.length) b.append(h('div', { class: 'banner warn' }, 'Estos Texture Packs requieren OptiFine y no se están usando: ' + S.blocked.join(', ') + '. ', h('button', { class: 'linkbtn', style: 'text-decoration:underline;color:inherit', text: 'Instalar OptiFine', onclick: () => showSettings('opti') })));
  if (m.needsLauncherUpdate) b.append(h('div', { class: 'banner bad', text: m.launcherMessage || 'Hay una actualización obligatoria del launcher.' }));
  if (m.status && m.status.source !== 'remote') b.append(h('div', { class: 'banner info', text: m.status.source === 'cache' ? 'Sin conexión con el repositorio: se usa la última configuración guardada.' : 'No se pudo leer la configuración remota. Comprueba tu conexión.' }));
}
function renderPlay() {
  const p = $('#playBtn'), t = $('#testBtn'), c = $('#cancelBtn');
  const sel = S.init.accounts.find((a) => a.selected);
  const busy = S.task.busy, run = S.game === 'running';
  p.disabled = busy || run; t.disabled = busy || run;
  p.textContent = run ? 'EN EJECUCIÓN' : busy ? (S.task.kind === 'play' ? 'PREPARANDO…' : 'ACTUALIZANDO…') : sel ? 'JUGAR / UNIRSE' : 'ELEGIR CUENTA';
  c.classList.toggle('hidden', !busy); $('#prog').classList.toggle('hidden', !busy); document.body.classList.toggle('busy', busy);
}
async function onPlay(opts) {
  if (!S.init.accounts.some((a) => a.selected)) { toast('Primero elige una cuenta o crea un perfil offline.', 'warn'); return showAccounts(); }
  try { await bridge.invoke('game:play', opts); } catch (e) { if (!/cancelada/i.test(e.message)) toast(e.message, 'error', 14000); }
}
const STEPS = [['minecraft', 'Minecraft'], ['java', 'Java'], ['optifine', 'OptiFine'], ['packs', 'Texture Packs'], ['launch', 'Iniciar']];
const PHASE_STEP = { minecraft: 0, 'minecraft-download': 0, java: 1, 'java-download': 1, optifine: 2, 'optifine-install': 2, packs: 3, launch: 4 };
function renderSteps() {
  const el = $('#steps'); el.replaceChildren();
  if (!S.task.busy) return;
  const showOpti = S.init.server.requireOptifine || S.settings.profile === 'optifine';
  STEPS.forEach(([id, label], i) => {
    if ((id === 'optifine' && !showOpti) || (id === 'launch' && S.task.kind !== 'play')) return;
    const st = i < S.stepIdx ? 'done' : i === S.stepIdx ? 'on' : '';
    el.append(h('span', { class: 'step ' + st, text: (st === 'done' ? '✔ ' : '') + label }));
  });
}
function onProgress(p) {
  if (!p.label) return;
  const idx = PHASE_STEP[p.phase]; if (idx !== undefined && idx > S.stepIdx) { S.stepIdx = idx; renderSteps(); }
  $('#progLabel').textContent = p.label;
  const f = $('#progFill'); f.classList.toggle('ind', p.percent == null); if (p.percent != null) f.style.width = p.percent.toFixed(1) + '%';
  $('#progInfo').textContent = p.total ? `${fmtB(p.done)} / ${fmtB(p.total)} · ${p.percent.toFixed(0)}%${p.speed ? ' · ' + fmtB(p.speed) + '/s' : ''}${p.eta ? ' · ' + fmtT(p.eta) : ''}` : '';
}
function crashHint(tail) {
  const t = tail.join('\n');
  if (/OutOfMemoryError/.test(t)) return 'A Minecraft se le acabó la memoria. Sube la RAM máxima en Ajustes → Rendimiento (o desactiva "Detectar automáticamente").';
  if (/Could not reserve enough space|Invalid maximum heap size|Could not create the Java Virtual Machine/i.test(t)) return 'La memoria asignada es demasiado alta para tu equipo. Bájala en Ajustes → Rendimiento.';
  if (/UnsupportedClassVersionError/.test(t)) return 'La versión de Java no es la correcta. En Ajustes → Rendimiento elige "Automático (oficial de Mojang)".';
  if (/ClassNotFoundException|NoClassDefFoundError|Could not find or load main class|ZipException|Invalid or corrupt jarfile/i.test(t)) return 'Faltan o están dañados archivos del juego. Pulsa "Reparar instalación".';
  if (/Pixel format not accelerated|GLFW error|OpenGL/i.test(t)) return 'Problema con los gráficos: actualiza el controlador de tu tarjeta gráfica.';
  return 'Si se repite, prueba "Reparar instalación"; si sigue, copia el informe y envíalo al administrador.';
}
function onCrash(c) {
  const rep = h('button', { class: 'btn', text: 'Copiar informe', onclick: async (e) => { try { await navigator.clipboard.writeText(await bridge.invoke('diag:report')); e.target.textContent = 'Copiado'; } catch { toast('No se pudo copiar el informe', 'warn'); } } });
  modal('Minecraft se cerró inesperadamente', h('div', { class: 'mbody' }, h('div', { class: 'hint', text: crashHint(c.tail) }), h('p', { class: 'muted', text: 'Código de salida ' + c.code + '. Últimas líneas del registro:' }), h('pre', { class: 'log', text: c.tail.join('\n') }),
    h('div', { class: 'item' }, h('div', { class: 'grow' }), h('button', { class: 'btn primary', text: 'Reparar instalación', onclick: () => { closeModal(); quiet(bridge.invoke('game:repair')); } }), rep, h('button', { class: 'btn', text: 'Abrir registros', onclick: () => bridge.invoke('game:open-logs') }))));
}
function onUpdate(u) {
  S.upd = u; const c = $('#updChip');
  c.classList.toggle('hidden', !['downloading', 'ready'].includes(u.state));
  c.textContent = u.state === 'ready' ? 'Reiniciar para actualizar el launcher (v' + u.version + ')' : 'Actualizando launcher ' + (u.percent || 0) + '%';
}

/* ---------- Noticias ---------- */
const cssUrl = (u) => `url("${String(u).replace(/["\\()\s]/g, encodeURIComponent)}")`;
async function loadNews() {
  try { const r = await bridge.invoke('news:get'); S.news = r.items.sort((a, b) => (b.pinned - a.pinned) || String(b.date).localeCompare(a.date)); } catch { S.news = []; }
  const hero = $('#hero'), grid = $('#newsGrid'); grid.replaceChildren();
  $('#latestHead').classList.toggle('hidden', S.news.length < 2);
  const f = S.news[0];
  hero.style.backgroundImage = f && f.image ? cssUrl(f.image) : '';
  if (!f) {
    hero.onclick = null; hero.style.cursor = 'default';
    hero.replaceChildren(h('div', { class: 'txt' }, h('span', { class: 'tag', text: 'Bienvenido' }), h('h3', { text: S.init.brand.name }), h('p', { text: S.init.brand.tagline })), h('div', { class: 'em' }, h('img', { src: 'assets/logo.png', alt: '' })));
    return;
  }
  hero.style.cursor = 'pointer';
  hero.replaceChildren(h('div', { class: 'txt' }, h('span', { class: 'tag', text: f.pinned ? 'Destacado' : f.type }), h('h3', { text: f.title }), h('p', { text: f.summary }), h('button', { class: 'btn', text: 'Leer más' })), f.image ? null : h('div', { class: 'em' }, h('img', { src: 'assets/logo.png', alt: '' })));
  hero.onclick = () => showNews(f);
  for (const n of S.news.slice(1, 7)) grid.append(h('article', { class: 'ncard', onclick: () => showNews(n) }, h('div', { class: 'img' + (n.image ? '' : ' noimg'), style: n.image ? 'background-image:' + cssUrl(n.image) : '' }), h('div', { class: 'b' }, h('h4', { text: n.title }), h('p', { text: n.summary }), h('small', { text: fmtD(n.date) }))));
}
function showNews(n) {
  modal(n.title, h('div', { class: 'mbody news-body' }, n.image ? h('img', { class: 'news-img', src: n.image, alt: '' }) : null, h('span', { class: 'tag', text: n.type }), h('small', { class: 'muted', text: '  ' + fmtD(n.date) }), h('p', { text: '' }),
    ...(n.body || n.summary).split(/\n{2,}/).map((t) => h('p', { text: t })), n.url ? h('button', { class: 'btn', text: 'Abrir enlace', onclick: () => openUrl(n.url) }) : null));
}
function showNewsList() {
  modal('Noticias y novedades', h('div', { class: 'mbody list' }, S.news.length ? S.news.map((n) => h('div', { class: 'item', onclick: () => showNews(n), style: 'cursor:pointer' }, h('div', { class: 'grow' }, h('b', { text: n.title }), h('small', { text: fmtD(n.date) + ' · ' + n.type })), h('span', { text: '›' }))) : h('p', { class: 'muted', text: 'No hay noticias.' })));
}
const kv = (k, v) => h('div', { class: 'field' }, h('label', { text: k }), h('span', { text: String(v) }));
function showInfo() {
  const s = S.init.server, u = S.init.urls;
  modal('Información', h('div', { class: 'mbody' },
    h('h4', { class: 'grp', text: 'Servidor' }),
    kv('Nombre', s.name), kv('Dirección', s.address + ':' + s.port), kv('Versión de Minecraft', s.minecraftVersion), kv('Estado', S.srv ? (S.srv.online ? 'En línea' + (S.srv.latency != null ? ' · ' + S.srv.latency + ' ms' : '') : 'Sin respuesta') : '—'),
    S.srv && S.srv.online ? kv('Mensaje', S.srv.motd || '—') : null,
    h('div', { class: 'item' }, h('div', { class: 'grow' }), h('button', { class: 'btn', text: 'Discord', onclick: () => openUrl(u.discord) }), h('button', { class: 'btn', text: 'Sitio web', onclick: () => openUrl(u.website) }), h('button', { class: 'btn', text: 'Aviso legal', onclick: showLegalDoc }), h('button', { class: 'btn', text: 'Novedades', onclick: () => showChangelog() })),
    h('h4', { class: 'grp', text: 'Tu actividad' }), kv('Tiempo jugado', fmtDur(S.settings.stats && S.settings.stats.playSeconds)), kv('Sesiones', (S.settings.stats && S.settings.stats.sessions) || 0), kv('Última vez', S.settings.stats && S.settings.stats.lastPlayed ? fmtDT(S.settings.stats.lastPlayed) : '—'),
    h('h4', { class: 'grp', text: 'Atajos' }), h('p', { class: 'muted', text: 'Enter: jugar · Esc: cerrar ventana · F5: actualizar · Ctrl + , : ajustes · F12: herramientas de desarrollo' }),
    h('h4', { class: 'grp', text: 'Créditos' }),
    h('p', { text: 'Launcher de la comunidad ' + S.init.brand.name + ' · v' + S.init.version }),
    h('div', { class: 'note', text: 'No afiliado a Mojang ni a Microsoft. Minecraft es una marca de Mojang Studios. El juego se descarga desde los servidores oficiales de Mojang; este launcher no incluye archivos del juego. La música ambiental por defecto es original y se genera dentro del launcher.' })));
}

/* ---------- Multimedia publicada por el servidor ---------- */
async function loadMedia() {
  try { S.media = await bridge.invoke('media:get'); } catch { return; }
  const m = S.media;
  $('#bgimg').style.backgroundImage = m.background ? cssUrl(m.background) : '';
  const v = $('#bgvideo');
  if (m.video && S.settings.media.video) { if (v.getAttribute('src') !== m.video) v.src = m.video; v.play().catch(() => {}); v.style.display = ''; }
  else { v.pause(); v.removeAttribute('src'); v.style.display = 'none'; }
  $('#musicCtl').title = m.tracks.length ? 'Música del servidor' : 'Música ambiental';
  if (m.tracks.length && !audio.dataset.ready) {
    audio.dataset.ready = '1'; let i = 0; audio.src = m.tracks[0].url;
    audio.onended = () => { i = (i + 1) % S.media.tracks.length; audio.src = S.media.tracks[i].url; audio.play().catch(() => {}); };
    if (window.Ambient.playing) { window.Ambient.stop(); if (S.settings.audio.music) audio.play().catch(() => {}); }
  }
  syncMusicBtn();
}

/* ---------- Ajustes ---------- */
const TABS = [['perf', 'Rendimiento'], ['gfx', 'Gráficos'], ['packs', 'Texture Packs'], ['media', 'Multimedia'], ['opti', 'OptiFine'], ['gen', 'General'], ['priv', 'Privacidad y legal']];
async function showSettings(tab = 'perf') {
  S.mem = S.mem || await call('system:memory');
  S.settings = await call('settings:get');
  const body = h('div', { class: 'mbody' });
  const tabs = h('div', { class: 'tabs' });
  const go = async (t) => { for (const b of tabs.children) b.classList.toggle('on', b.dataset.t === t); body.replaceChildren(); await TAB[t](body); };
  for (const [id, label] of TABS) tabs.append(h('button', { 'data-t': id, text: label, onclick: () => go(id) }));
  modal('Ajustes', body, { tabs });
  go(tab);
}
function ctl(label, hint, input) { return h('div', { class: 'field' }, h('label', {}, label, hint ? h('small', { text: hint }) : null), input); }
function check(get, set) { return h('input', { type: 'checkbox', checked: get() ? true : null, onchange: (e) => quiet(Promise.resolve(set(e.target.checked))) }); }
function num(get, set, min, max, step = 1) { return h('input', { type: 'number', value: get(), min, max, step, onchange: (e) => { const v = Math.min(max, Math.max(min, +e.target.value || min)); e.target.value = v; quiet(Promise.resolve(set(v))); } }); }
function sel(get, opts, set) { const s = h('select', { onchange: (e) => quiet(Promise.resolve(set(e.target.value))) }, opts.map(([v, t]) => h('option', { value: v, text: t }))); s.value = get(); return s; }
function range(get, min, max, step, set, fmt) {
  const val = h('span', { class: 'val', text: fmt(get()) });
  const r = h('input', { type: 'range', min, max, step, value: get(), oninput: (e) => { val.textContent = fmt(+e.target.value); }, onchange: (e) => quiet(Promise.resolve(set(+e.target.value))) });
  return h('div', { style: 'display:flex;align-items:center;gap:8px' }, r, val);
}
const gset = (k) => (v) => saveSettings({ graphics: { [k]: v } });

const TAB = {
  async perf(b) {
    const s = S.settings, m = S.mem;
    if (S.init.server.requireOptifine) b.append(h('div', { class: 'note', text: 'Este servidor usa OptiFine: se descarga de su web oficial y se instala solo al pulsar JUGAR. No tienes que hacer nada.' }));
    b.append(h('div', { class: 'note', text: `Tu equipo tiene ${(m.totalMb / 1024).toFixed(1)} GB de RAM. Máximo recomendado para Minecraft: ${(m.maxAllowed / 1024).toFixed(1)} GB.` }),
      ctl('Detectar memoria automáticamente', `Usará ${(m.auto.max / 1024).toFixed(1)} GB`, check(() => s.ram.auto, (v) => { s.ram.auto = v; return saveSettings({ ram: { auto: v } }); })),
      ctl('RAM mínima', null, range(() => s.ram.min, 512, m.maxAllowed, 256, (v) => saveSettings({ ram: { min: v, max: Math.max(v, s.ram.max) } }), (v) => (v / 1024).toFixed(2) + ' GB')),
      ctl('RAM máxima', null, range(() => Math.min(s.ram.max, m.maxAllowed), 1024, m.maxAllowed, 256, (v) => saveSettings({ ram: { max: v, min: Math.min(v, s.ram.min) } }), (v) => (v / 1024).toFixed(2) + ' GB')),
      h('h4', { class: 'grp', text: 'Java y versión' }),
      ctl('Java', 'Recomendado: el runtime oficial de Mojang (se instala solo)', sel(() => s.javaMode, [['managed', 'Automático (oficial de Mojang)'], ['custom', 'Mi propia instalación']], (v) => saveSettings({ javaMode: v }))),
      ctl('Ruta de Java personalizada', 'Solo con "Mi propia instalación" (Java 21+)', h('div', { style: 'display:flex;gap:6px' }, h('input', { type: 'text', class: 'in', value: s.javaPath, readonly: true }), h('button', { class: 'btn', text: 'Elegir…', onclick: async (e) => { const f = await call('dialog:file', 'java'); if (f) { await saveSettings({ javaPath: f }); e.target.previousSibling.value = f; } } }))),
      ctl('Versión del juego', 'Obligatoria del servidor: ' + S.init.server.minecraftVersion, sel(() => s.profile, [['vanilla', 'Minecraft ' + S.init.server.minecraftVersion + ' (normal)'], ['optifine', 'Con OptiFine']], (v) => saveSettings({ profile: v }))),
      ctl('Argumentos JVM adicionales', 'Avanzado. Se bloquean agentes y comandos por seguridad.', h('input', { type: 'text', class: 'in', style: 'min-width:260px', value: s.jvmArgs, placeholder: '-XX:+UseZGC', onchange: (e) => quiet(saveSettings({ jvmArgs: e.target.value })) })),
      h('h4', { class: 'grp', text: 'Ventana y conexión' }),
      ctl('Pantalla completa', null, check(() => s.fullscreen, (v) => saveSettings({ fullscreen: v }))),
      ctl('Resolución de ventana', '0 = predeterminada', h('div', { style: 'display:flex;gap:6px;align-items:center' }, num(() => s.width, (v) => saveSettings({ width: v }), 0, 7680), '×', num(() => s.height, (v) => saveSettings({ height: v }), 0, 4320))),
      ctl('Conectar al servidor al iniciar', null, check(() => s.joinServer, (v) => saveSettings({ joinServer: v }))),
      ctl('Minimizar el launcher al jugar', null, check(() => s.closeOnPlay, (v) => saveSettings({ closeOnPlay: v }))));
  },
  async gfx(b) {
    const s = S.settings, g = s.graphics;
    b.append(h('div', { class: 'note', text: 'Se aplican al options.txt de Minecraft al pulsar JUGAR, solo si activas la primera casilla. Lo que no aparezca aquí se ajusta dentro del juego (Opciones).' }),
      ctl('Aplicar estos ajustes al iniciar', 'Si está desactivado, se respetan tus opciones del juego', check(() => g.apply, gset('apply'))),
      ctl('Distancia de renderizado', null, range(() => g.renderDistance, 2, 32, 1, gset('renderDistance'), (v) => v + ' chunks')),
      ctl('Distancia de simulación', null, range(() => g.simulationDistance, 5, 32, 1, gset('simulationDistance'), (v) => v + ' chunks')),
      ctl('Límite de FPS', '260 = ilimitado', range(() => g.maxFps, 10, 260, 10, gset('maxFps'), (v) => (v >= 260 ? '∞' : v))),
      ctl('VSync', null, check(() => g.vsync, gset('vsync'))),
      ctl('Calidad gráfica', null, sel(() => g.quality, [['fast', 'Rápida'], ['fancy', 'Detallada'], ['fabulous', 'Fabulosa']], gset('quality'))),
      ctl('Partículas', null, sel(() => g.particles, [['all', 'Todas'], ['decreased', 'Reducidas'], ['minimal', 'Mínimas']], gset('particles'))),
      ctl('Iluminación suave', null, check(() => g.smoothLighting, gset('smoothLighting'))),
      ctl('Nubes', null, sel(() => g.clouds, [['true', 'Detalladas'], ['fast', 'Rápidas'], ['false', 'Desactivadas']], gset('clouds'))),
      ctl('Mipmaps', null, range(() => g.mipmaps, 0, 4, 1, gset('mipmaps'), (v) => (v === 0 ? 'No' : v))),
      ctl('Idioma del juego', null, sel(() => s.lang, [['es_es', 'Español (España)'], ['es_mx', 'Español (México)'], ['en_us', 'English (US)']], (v) => saveSettings({ lang: v }))),
      h('div', { class: 'note', text: 'OptiFine añade más opciones de vídeo dentro del juego cuando está instalado.' }));
  },
  async packs(b) {
    const draw = async (list) => {
      const active = h('div', { class: 'list' });
      b.replaceChildren(h('div', { class: 'note', text: 'Los packs obligatorios se descargan y actualizan solos y se activan automáticamente. Los opcionales los eliges tú. Para comprobarlos en el juego usa el "Modo prueba".' }),
        h('div', { class: 'item' }, h('div', { class: 'grow' }, h('small', { text: list.length + ' packs en el servidor' })), h('button', { class: 'btn', text: 'Verificar integridad', onclick: async (e) => { e.target.disabled = true; try { const r = await call('packs:verify'); await draw(r.after); toast(r.before.some((p) => p.corrupt || p.outdated) ? 'Se repararon o actualizaron archivos.' : 'Todos los packs están íntegros.', 'ok'); } catch { /* notificado */ } e.target.disabled = false; } })),
        h('div', { class: 'list' }, list.length ? list.map((p) => packItem(p, draw)) : h('p', { class: 'muted', text: 'El servidor aún no tiene Texture Packs publicados.' })),
        h('h4', { class: 'grp', text: 'Activos ahora en Minecraft (options.txt)' }), active);
      try {
        const a = await bridge.invoke('packs:active');
        if (!a.exists) active.append(h('p', { class: 'muted', text: 'Aún no existe options.txt: se crea al pulsar Jugar o Modo prueba.' }));
        else for (const e of a.entries) active.append(h('div', { class: 'item' }, h('span', { class: 'pk' + (e.present ? '' : ' miss'), text: e.entry }), h('div', { class: 'grow' }), h('span', { class: 'badge ' + (e.builtin ? 'req' : e.private ? 'opt' : e.present ? 'ok' : 'bad'), text: e.builtin ? 'INTEGRADO' : e.private ? 'PRIVADO · SE DESCIFRA AL JUGAR' : e.present ? 'ARCHIVO OK' : 'FALTA EL ARCHIVO' })));
      } catch { /* sin datos */ }
    };
    await draw(await call('packs:list'));
  },
  async media(b) {
    const s = S.settings;
    b.append(ctl('Música ambiental', hasTracks() ? 'Pistas publicadas por el servidor' : 'Música original incluida en el launcher', check(() => s.audio.music, (v) => setMusic(v))),
      ctl('Volumen de la música', null, range(() => s.audio.volume, 0, 1, 0.05, async (v) => { await saveSettings({ audio: { volume: v } }); applyVolume(); }, (v) => Math.round(v * 100) + '%')),
      ctl('Silenciar', null, check(() => s.audio.muted, async (v) => { await saveSettings({ audio: { muted: v } }); applyVolume(); })),
      ctl('Vídeo de fondo', 'Si no hay vídeo publicado se usa el fondo del launcher', check(() => s.media.video, async (v) => { await saveSettings({ media: { video: v } }); loadMedia(); })),
      ctl('Efectos visuales y animaciones', 'Desactívalos para ahorrar recursos', check(() => s.media.effects, async (v) => { await saveSettings({ media: { effects: v } }); applySettingsFx(); })),
      h('h4', { class: 'grp', text: 'Accesibilidad' }),
      ctl('Tamaño de la interfaz', 'También con Ctrl + / Ctrl - / Ctrl 0', range(() => (s.ui && s.ui.scale) || 1, 0.8, 1.3, 0.05, async (v) => { await saveSettings({ ui: { scale: v } }); applyUi(); }, (v) => Math.round(v * 100) + ' %')),
      reducedMotion() ? h('div', { class: 'note', text: 'Windows tiene activado «reducir animaciones»: el launcher lo respeta automáticamente.' }) : null,
      h('div', { class: 'note', text: 'La música, los vídeos y las imágenes del servidor se actualizan solos desde el repositorio.' }));
  },
  async opti(b) {
    b.append(h('p', { class: 'muted', text: 'Consultando optifine.net…' }));
    const i = await call('optifine:info'); b.replaceChildren();
    const c = i.check;
    b.append(h('div', { class: 'item' }, h('div', { class: 'grow' }, h('b', { text: 'OptiFine para Minecraft ' + i.mcVersion }), h('small', { text: c.available === true ? (c.stable ? 'Versión oficial disponible: ' + c.versions.join(', ') : 'Solo preliminares: ' + c.versions.join(', ')) : c.reason })), h('span', { class: 'badge ' + (c.available === true ? (c.stable ? 'ok' : 'warn') : 'bad'), text: c.available === true ? (c.stable ? 'DISPONIBLE' : 'PREVIEW') : c.available === false ? 'NO DISPONIBLE' : 'SIN DATOS' })),
      h('div', { class: 'item' }, h('div', { class: 'grow' }, h('b', { text: 'Instalado' }), h('small', { text: i.installed.length ? i.installed.join(', ') : 'No instalado' }))),
      h('div', { class: 'note', text: S.init.server.requireOptifine ? 'Este servidor usa OptiFine: se instala automáticamente la primera vez que pulsas JUGAR (descarga oficial de optifine.net). Aquí puedes forzar la instalación o reintentarla.' : 'Puedes instalar OptiFine automáticamente (descarga oficial de optifine.net) y elegir "Con OptiFine" en Rendimiento.' }),
      h('div', { class: 'item' }, h('div', { class: 'grow' }, h('b', { text: 'Instalación automática' }), h('small', { text: 'Descarga el .jar oficial y lo instala sin ventanas' })), h('button', { class: 'btn primary', text: i.installed.length ? 'Reinstalar / comprobar' : 'Instalar OptiFine ahora', disabled: c.available === false || S.task.busy, onclick: async (e) => { e.target.disabled = true; try { const r = await call('optifine:auto'); if (r) { toast('OptiFine instalado: ' + r.join(', '), 'ok'); refreshBlocked(); b.replaceChildren(); TAB.opti(b); } } catch { /* notificado */ } e.target.disabled = false; } })),
      h('h4', { class: 'grp', text: 'Instalación manual (solo si la automática falla)' }),
      h('div', { class: 'item' }, h('div', { class: 'grow' }, h('small', { text: 'Descarga el .jar de la página oficial y elige uno de estos botones.' })), h('button', { class: 'btn', text: 'Abrir página oficial', onclick: () => quiet(bridge.invoke('optifine:open')) }), h('button', { class: 'btn', text: 'Elegir archivo…', disabled: c.available === false || S.task.busy, onclick: async (e) => { e.target.disabled = true; try { const r = await call('optifine:install'); if (r) { toast('OptiFine instalado: ' + r.join(', '), 'ok'); refreshBlocked(); b.replaceChildren(); TAB.opti(b); } } catch { /* notificado */ } e.target.disabled = false; } }), h('button', { class: 'btn', text: 'Usar el de Descargas', disabled: c.available === false || S.task.busy, onclick: async (e) => { e.target.disabled = true; try { const r = await call('optifine:install', 'auto'); if (r) { toast('OptiFine instalado: ' + r.join(', '), 'ok'); refreshBlocked(); b.replaceChildren(); TAB.opti(b); } } catch { /* notificado */ } e.target.disabled = false; } })));
  },
  async priv(b) {
    const c = S.settings.consent || {};
    b.append(h('div', { class: 'note', text: `Aceptaste el aviso legal (versión ${c.version || '—'}) el ${c.at ? fmtDT(c.at) : '—'}.` }),
      h('h4', { class: 'grp', text: 'Permisos opcionales' }),
      ctl('Mostrar mi avatar de Minecraft', 'Consulta mc-heads.net con tu UUID. Si lo desactivas se muestra una imagen genérica.', check(() => !!c.avatar, async (v) => { S.settings.consent = await call('legal:set-avatar', v); renderAccount(); })),
      h('h4', { class: 'grp', text: 'Documentos' }),
      h('div', { class: 'item' }, h('div', { class: 'grow' }, h('b', { text: 'Aviso legal, términos y privacidad' }), h('small', { text: 'Qué hace el launcher, qué datos trata y con quién se conecta' })), h('button', { class: 'btn', text: 'Leer', onclick: showLegalDoc })),
      h('h4', { class: 'grp', text: 'Tus datos' }),
      h('div', { class: 'item' }, h('div', { class: 'grow' }, h('b', { text: 'Borrar mis datos del launcher' }), h('small', { text: 'Elimina tus sesiones, ajustes, caché y registros. No borra tus mundos ni la carpeta del juego.' })),
        h('button', { class: 'btn danger', text: 'Borrar…', onclick: async () => { if (!(await confirmModal('Borrar mis datos', 'Se cerrarán tus sesiones de Microsoft y Discord y se eliminarán tus ajustes, la caché y los registros. Tus mundos y la carpeta del juego no se tocan. Volverás a ver el aviso legal.', 'Borrar mis datos'))) return showSettings('priv'); try { await call('legal:wipe'); location.reload(); } catch { showSettings('priv'); } } })),
      h('div', { class: 'item' }, h('div', { class: 'grow' }, h('b', { text: 'Revocar mi aceptación' }), h('small', { text: 'Cierra el launcher y volverá a pedirte el consentimiento la próxima vez.' })),
        h('button', { class: 'btn danger', text: 'Revocar y salir', onclick: async () => { if (!(await confirmModal('Revocar aceptación', 'El launcher se cerrará y no podrás usarlo hasta aceptar de nuevo el aviso legal.', 'Revocar y salir'))) return showSettings('priv'); quiet(bridge.invoke('legal:revoke')); } })));
  },
  async gen(b) {
    const s = S.settings, p = S.init.paths;
    const act = (label, fn, cls = '') => h('button', { class: 'btn ' + cls, text: label, onclick: fn });
    b.append(ctl('Carpeta de instalación', p.root + (s.installDir ? '' : ' (predeterminada)') + ' — al cambiarla, Minecraft se instalará de nuevo allí', h('button', { class: 'btn', text: 'Cambiar…', onclick: async () => { const f = await call('dialog:folder'); if (f) { await saveSettings({ installDir: f }); toast('Carpeta cambiada. Pulsa JUGAR para instalar allí.', 'ok'); const i = await call('app:init'); S.init.paths = i.paths; } } })),
      h('h4', { class: 'grp', text: 'Mantenimiento' }),
      h('div', { class: 'list' },
        h('div', { class: 'item' }, h('div', { class: 'grow' }, h('b', { text: 'Comprobar actualizaciones' }), h('small', { text: 'Minecraft, Java, packs y multimedia' })), act('Comprobar', () => { closeModal(); quiet(bridge.invoke('game:update')); })),
        h('div', { class: 'item' }, h('div', { class: 'grow' }, h('b', { text: 'Reparar instalación' }), h('small', { text: 'Verifica el hash de todos los archivos y repara los dañados' })), act('Reparar', () => { closeModal(); quiet(bridge.invoke('game:repair')); })),
        h('div', { class: 'item' }, h('div', { class: 'grow' }, h('b', { text: 'Limpiar archivos temporales' })), act('Limpiar', async () => { const n = await call('game:clean'); toast('Liberados ' + fmtB(n), 'ok'); })),
        h('div', { class: 'item' }, h('div', { class: 'grow' }, h('b', { text: 'Diagnóstico' }), h('small', { text: 'Informe para pedir ayuda: packs, OptiFine, options.txt y registros' })), act('Ver informe', showDiag)),
        h('div', { class: 'item' }, h('div', { class: 'grow' }, h('b', { text: 'Carpetas' })), act('Minecraft', () => bridge.invoke('game:open-folder')), act('Capturas', () => bridge.invoke('game:open-screenshots')), act('Registros', () => bridge.invoke('game:open-logs'))),
        h('div', { class: 'item' }, h('div', { class: 'grow' }, h('b', { text: 'Restaurar configuración predeterminada' }), h('small', { text: 'No borra tus cuentas ni tus mundos' })), act('Restaurar', async () => { S.settings = await call('settings:reset'); applySettingsFx(); toast('Configuración restaurada', 'ok'); showSettings('gen'); }, 'danger'))));
  },
};
function packItem(p, redraw) {
  const state = p.blocked ? h('span', { class: 'badge warn', text: 'SOLO CON OPTIFINE' }) : p.corrupt ? h('span', { class: 'badge bad', text: 'DAÑADO' }) : p.outdated ? h('span', { class: 'badge warn', text: 'ACTUALIZABLE' }) : p.installed ? h('span', { class: 'badge ok', text: 'INSTALADO' }) : h('span', { class: 'badge', text: 'NO INSTALADO' });
  const act = async (ch, ...a) => { try { redraw(await call(ch, ...a)); } catch { /* notificado */ } };
  const hist = p.history.length ? h('details', {}, h('summary', { class: 'muted', text: 'Historial (' + p.history.length + ')' }), ...p.history.map((x) => h('small', { text: 'v' + x.version + ' · ' + fmtD(x.date) + ' · ' + x.sha256.slice(0, 10) }))) : null;
  const up = h('button', { class: 'btn', title: 'Subir prioridad', onclick: () => act('packs:priority', p.id, 1) }); setIcon(up, 'up');
  const dn = h('button', { class: 'btn', title: 'Bajar prioridad', style: 'transform:scaleY(-1)', onclick: () => act('packs:priority', p.id, -1) }); setIcon(dn, 'up');
  return h('div', { class: 'item' }, h('div', { class: 'grow' }, h('b', { text: p.name }), h('small', { text: `v${p.version} · ${fmtB(p.size)}${p.updatedAt ? ' · ' + fmtD(p.updatedAt) : ''}${p.packFormat ? ' · formato ' + p.packFormat : ''} · prioridad ${p.priority}` }), p.description ? h('small', { text: p.description }) : null, hist),
    p.encrypted ? h('span', { class: 'badge opt', title: 'Distribuido cifrado; se descifra solo al jugar', text: 'PRIVADO' }) : null,
    p.requiresOptifine ? h('span', { class: 'badge opt', title: 'Solo se instala y activa jugando con OptiFine', text: 'OPTIFINE' }) : null,
    h('span', { class: 'badge ' + (p.category === 'required' ? 'req' : 'opt'), text: p.category === 'required' ? 'OBLIGATORIO' : 'OPCIONAL' }), state, up, dn,
    p.category === 'optional' ? [p.installed ? h('label', { style: 'display:flex;gap:5px;align-items:center' }, h('input', { type: 'checkbox', checked: p.enabled ? true : null, onchange: (e) => act('packs:toggle', p.id, e.target.checked) }), 'Activo') : null,
      h('button', { class: 'btn' + (p.installed ? ' danger' : ' primary'), text: p.installed ? 'Quitar' : 'Instalar', disabled: S.task.busy, onclick: (e) => { e.target.disabled = true; act(p.installed ? 'packs:uninstall' : 'packs:install', p.id); } })] : null);
}

boot().catch((e) => toast('Error al iniciar: ' + e.message, 'error', 20000));
