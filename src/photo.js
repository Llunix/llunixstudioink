// Pantalla principal: subes una foto o un diseño, la app saca sus colores y,
// para cada uno, te dice qué tintas usar, en qué proporción y cuántos caps
// preparar.
import { extractPalette, sampleAt, findRecipes, apportion, labelPixels, hexToOklab } from './engine/index.ts';
import { INKS } from './inks.js';
import { setMix } from './mixer.js';
import { esc, toast, textOn, matchLabel, DISCLAIMER } from './ui.js';
import { PLAN, canAnalysePhoto, registerPhotoUse, photosLeft } from './plan.js';

const MAX_SIDE = 800; // se reduce la foto para analizarla rápido en móvil

/*
 * SUPOSICIONES del cálculo de cantidades (orientativas, ajustables en «Ajustes del cálculo»):
 * - 1 gota ≈ 0,05 ml.
 * - Capacidad útil de un cap: pequeño ≈ 8 gotas, mediano ≈ 15, grande ≈ 25.
 * - Consumo: unas 5 gotas por cada 10 cm² de color relleno, más un 30 % de margen.
 */
const CAPS = {
  s: { label: 'Pequeño', drops: 8 },
  m: { label: 'Mediano', drops: 15 },
  l: { label: 'Grande', drops: 25 },
};
const MARGIN = 1.3;

const saved = JSON.parse(localStorage.getItem('photo-settings') || '{}');
const state = {
  name: '',
  img: null,          // { data, width, height }
  colors: 8,
  maxInks: 3,
  includeBg: false,
  widthCm: saved.widthCm ?? 10,
  cap: saved.cap ?? 'm',
  dropsPer10: saved.dropsPer10 ?? 5,
  palette: [],
  manual: [],
  removed: new Set(),
  results: new Map(), // hex -> { recipe, parts } | { none: true }
  busy: false,
  view: 'foto',       // 'foto' | 'mapa' en el panel de la imagen
  focus: null,        // color resaltado en el mapa
  picking: false,     // modo «Añadir color»: el siguiente toque en la foto añade ese color
  labels: null,       // { key, labels, colors } caché de a qué color va cada píxel
};
const saveSettings = () => localStorage.setItem('photo-settings', JSON.stringify({ widthCm: state.widthCm, cap: state.cap, dropsPer10: state.dropsPer10 }));

let view;

// Aviso de la fase gratuita (o de las fotos que quedan) encima de la pantalla de inicio.
function planStrip() {
  if (state.img) return '';
  if (PLAN.earlyAccess) return `<a class="ea-strip" href="#/pro"><span aria-hidden="true">✨</span><span><b>Acceso anticipado:</b> todo gratis por tiempo limitado</span><span class="go">Ver →</span></a>`;
  const left = photosLeft();
  if (left === Infinity) return '';
  return `<a class="ea-strip" href="#/pro"><span aria-hidden="true">📷</span><span>Te quedan <b>${left}</b> fotos gratis este mes</span><span class="go">Pro →</span></a>`;
}

export function renderPhoto(v) {
  view = v;
  const heightCm = state.img ? Math.round(state.widthCm * state.img.height / state.img.width * 10) / 10 : null;
  view.innerHTML = `<h2>Mezclas desde una foto</h2>${planStrip()}${DISCLAIMER}
  <div class="layout-2">
    <section class="card">
      <label class="btn primary block photo-pick">📷 ${state.img ? 'Cambiar foto' : 'Subir foto o diseño'}
        <input type="file" accept="image/*" id="ph-file" hidden></label>
      <p class="muted small">Mejor el diseño original (archivo o dibujo escaneado). Si es una foto, con luz uniforme, sin sombras ni reflejos.</p>
      ${state.img ? `
        <div class="seg view-seg" role="group" aria-label="Ver">
          <button type="button" data-ph="view" data-v="foto" aria-pressed="${state.view === 'foto'}">Foto</button>
          <button type="button" data-ph="view" data-v="mapa" aria-pressed="${state.view === 'mapa'}">Mapa de colores</button></div>
        <div class="picker-wrap${state.picking ? ' picking' : ''}" id="ph-wrap"><canvas id="ph-canvas" width="${state.img.width}" height="${state.img.height}"></canvas></div>
        <button type="button" class="btn block add-color" data-ph="pick" aria-pressed="${state.picking}" ${state.view === 'mapa' ? 'hidden' : ''}>${state.picking ? 'Toca la foto donde está el color… (cancelar)' : '＋ Añadir color'}</button>
        <div class="map-legend" id="ph-legend" ${state.view === 'mapa' ? '' : 'hidden'}></div>
        <p class="muted small" id="ph-canvas-hint">${state.view === 'mapa' ? 'Toca un cap para ver solo sus zonas; tócalo otra vez para verlo todo. Lo gris claro no se pinta.' : 'Toca la foto para ir al cap de ese color. Para añadir un color que falte, pulsa «＋ Añadir color».'}</p>

        <label for="ph-width">Ancho del tatuaje</label>
        <div class="stepper"><button type="button" data-ph="width" data-d="-1" aria-label="Menos ancho">−</button>
          <input type="number" id="ph-width" min="1" max="200" step="0.5" value="${state.widthCm}" inputmode="decimal" aria-label="Ancho en centímetros">
          <button type="button" data-ph="width" data-d="1" aria-label="Más ancho">＋</button><span class="muted">cm</span></div>
        <p class="muted small" id="ph-size">≈ ${fmt(state.widthCm)} × ${fmt(heightCm)} cm</p>

        <label>Tamaño de cap</label>
        <div class="seg" role="group" aria-label="Tamaño de cap">${Object.entries(CAPS).map(([k, c]) => `<button type="button" data-ph="cap" data-k="${k}" aria-pressed="${state.cap === k}">${c.label}</button>`).join('')}</div>

        <label>Número de colores</label>
        <div class="stepper"><button type="button" data-ph="colors" data-d="-1" aria-label="Menos colores">−</button>
          <input type="number" id="ph-colors" min="2" max="12" value="${state.colors}" inputmode="numeric" aria-label="Número de colores">
          <button type="button" data-ph="colors" data-d="1" aria-label="Más colores">＋</button></div>
        <p class="muted small">Colores principales. Además se añaden los tonos vivos que ocupan poco (verdes, amarillos…).</p>

        <label>Máximo de tintas por mezcla</label>
        <div class="seg" role="group" aria-label="Máximo de tintas">${[1, 2, 3].map(n => `<button type="button" data-ph="max" data-n="${n}" aria-pressed="${state.maxInks === n}">${n}</button>`).join('')}</div>

        <label>Fondo</label>
        <button type="button" class="chip" data-ph="bg" aria-pressed="${state.includeBg}"><span class="dot" style="background:${bgHex() || '#fff'}"></span>${state.includeBg ? 'Contando el color de fondo' : 'Sin contar el fondo'}</button>

        <details class="settings"><summary>Ajustes del cálculo</summary>
          <label for="ph-cons">Consumo: gotas por cada 10 cm² de color</label>
          <div class="stepper"><button type="button" data-ph="cons" data-d="-1" aria-label="Menos consumo">−</button>
            <input type="number" id="ph-cons" min="1" max="50" value="${state.dropsPer10}" inputmode="numeric" aria-label="Gotas por 10 cm²">
            <button type="button" data-ph="cons" data-d="1" aria-label="Más consumo">＋</button></div>
          <p class="muted small">Estimación de partida (1 gota ≈ 0,05 ml, +30 % de margen). Caps: pequeño ≈ ${CAPS.s.drops} gotas, mediano ≈ ${CAPS.m.drops}, grande ≈ ${CAPS.l.drops}.
          Ajusta el consumo según tu técnica y lo que te sobre o falte.</p>
        </details>`
      : ''}
    </section>
    <section id="ph-results">${resultsHtml()}</section>
  </div>`;
  if (state.img) { drawImage(); renderLegend(); }
}

const fmt = n => String(n).replace('.', ',');
function bgHex() { return state.palette.find(c => c.isBackground)?.hex; }

function visibleColors() {
  return state.palette.concat(state.manual)
    .filter(c => !state.removed.has(c.hex) && (state.includeBg || !c.isBackground));
}

// Proporción respecto a los colores mostrados.
function pct(c) {
  const tot = visibleColors().reduce((a, x) => a + (x.share || 0), 0) || 1;
  return Math.max(1, Math.round((c.share / tot) * 100));
}

/** Cantidades para un color: gotas a preparar de cada tinta y número de caps. */
function plan(c, r) {
  const cap = CAPS[state.cap];
  const areaCm2 = c.share * state.widthCm * (state.widthCm * state.img.height / state.img.width);
  const needed = Math.max(2, Math.ceil(areaCm2 / 10 * state.dropsPer10 * MARGIN));
  // Con varias tintas, hace falta un mínimo de gotas para respetar la proporción.
  const minForRatio = r.recipe.components.length > 1 ? r.recipe.totalDrops : 1;
  const total = Math.max(needed, minForRatio);
  // Si la mezcla mínima es mayor que lo que hace falta (tonos muy claros: 1 gota
  // de color entre muchas de blanco), se prepara aparte y solo se llenan los caps necesarios.
  const caps = Math.max(1, Math.ceil(Math.min(total, Math.max(needed, cap.drops)) / cap.drops));
  const drops = apportion(r.parts.map(p => p.pct), total);
  return { areaCm2, needed, total, caps, drops, extra: total > needed };
}

function resultsHtml() {
  if (!state.img) return `<div class="card empty"><div class="big-emoji">🖼️</div>
    <p class="muted">Sube una foto o un diseño. Verás sus colores y, para cada uno, qué tintas mezclar, en qué proporción y cuántos caps preparar.</p></div>`;
  const cols = visibleColors();
  if (!cols.length) return '<p class="muted">No hay colores. Sube el número de colores o toca la foto para añadir uno.</p>';
  return `<div class="ph-strip" role="list" aria-label="Paleta de la foto">${cols.map(c => `
      <a role="listitem" href="#cup-${c.hex.slice(1)}" data-ph="jump" class="ph-chip" style="background:${c.hex};color:${textOn(c.hex)};flex-grow:${Math.max(4, c.manual ? 4 : pct(c))}">
        ${c.manual ? '✋' : pct(c) + '%'}</a>`).join('')}</div>
    ${capsHtml(cols)}
    ${skippedHtml()}
    ${summaryHtml(cols)}
    <details class="card more"><summary>Detalle por color</summary>
      <div class="result">${cols.map(colorCard).join('')}</div></details>
    <p class="muted small">ΔE mide la diferencia entre el color de la foto y la mezcla estimada: por debajo de 2 casi no se nota; por encima de 10 es claramente distinto.
    Las cantidades salen del tamaño del tatuaje y de cuánto ocupa cada color; son una estimación con margen.</p>`;
}

function ready(cols) {
  return !state.busy && cols.every(c => state.results.has(c.hex));
}

/** Lo principal: un cap dibujado por color, con el relleno repartido por tintas. */
function capsHtml(cols) {
  if (!ready(cols)) return '<div class="card"><p class="muted" style="margin:0">Calculando mezclas…</p></div>';
  const cap = CAPS[state.cap];
  const ok = cols.filter(c => state.results.get(c.hex).recipe);
  const total = ok.reduce((a, c) => a + plan(c, state.results.get(c.hex)).caps, 0);
  return `<section class="card">
    <h3 style="margin-top:0">Tus caps</h3>
    <p class="muted small" style="margin-top:0">${total} cap${total === 1 ? '' : 's'} ${cap.label.toLowerCase()}${total === 1 ? '' : 's'}. Llena cada cap con estas gotas; el círculo grande es el color que debería salir y el pequeño, el de la foto.</p>
    <div class="cups">${cols.map(cupHtml).join('')}</div>
  </section>`;
}

/** Colores que no se pintan (fondo detectado o marcados a mano), para poder recuperarlos. */
function skippedHtml() {
  const all = state.palette.concat(state.manual);
  const skipped = all.filter(c => state.removed.has(c.hex) || (!state.includeBg && c.isBackground));
  if (!skipped.length) return '';
  return `<div class="card skipped"><strong class="small">No se pintan</strong>
    <span class="muted small">Toca uno para volver a contarlo.</span>
    <div class="chips">${skipped.map(c => `<button type="button" class="chip" data-ph="restore" data-hex="${c.hex}" data-bg="${c.isBackground}">
      <span class="dot" style="background:${c.hex}"></span>${c.isBackground ? 'Fondo' : c.hex.toUpperCase()}</button>`).join('')}</div></div>`;
}

/** Lleva al cap de un color de la barra de arriba y lo resalta un momento. */
function flashCup(sel) {
  const card = document.querySelector(sel);
  if (!card) return;
  card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  document.querySelectorAll('.cup-card.flash').forEach(x => x.classList.remove('flash'));
  void card.offsetWidth; // reinicia la animación si se pulsa dos veces
  card.classList.add('flash');
  clearTimeout(flashCup.t);
  flashCup.t = setTimeout(() => card.classList.remove('flash'), 2200);
}

function cupHtml(c, i) {
  const r = state.results.get(c.hex);
  if (!r?.recipe) return `<div class="cup-card" id="cup-${c.hex.slice(1)}"><div class="cup-top"><span class="cup-color" style="background:${c.hex}"></span></div><p class="small">Sin mezcla con tus tintas.</p></div>`;
  const p = plan(c, r);
  // Si hacen falta varios caps, se prepara la mezcla entera de una vez (gotas
  // totales) y se reparte: así no se distorsiona la proporción al redondear.
  const drops = p.drops;
  const m = matchLabel(r.recipe.deltaE);
  // Segmentos del relleno: de abajo arriba, la tinta principal abajo.
  const segs = r.parts.map((x, k) => `<div class="seg-ink" style="background:${x.hex};flex-grow:${Math.max(x.pct, 8)}" title="${esc(x.name)} ${x.pct} %"></div>`).join('');
  return `<div class="cup-card" id="cup-${c.hex.slice(1)}">
    <div class="cup-head"><span class="muted small">Cap ${i + 1}${p.caps > 1 ? ` <strong class="times">×${p.caps}</strong>` : ''}</span></div>
    <div class="cup-top"><span class="cup-color" style="background:${r.recipe.predictedHex}" title="Resultado estimado"></span>
      <span class="cup-ref" style="background:${c.hex}" title="Color de la foto"></span></div>
    <div class="cup" aria-hidden="true"><div class="cup-fill">${segs}</div></div>
    <ul class="cup-legend">${r.parts.map((x, k) => `<li><span class="dot" style="background:${x.hex}"></span><span class="nm">${esc(x.name)}</span>
      <span class="pc">${x.pct}%</span><span class="gt">${drops[k]} <small>gota${drops[k] === 1 ? "" : "s"}</small></span></li>`).join('')}</ul>
    <p class="cup-foot small">${p.extra && p.total > p.caps * CAPS[state.cap].drops ? `Mezcla ${p.total} gotas en un vaso y llena ${p.caps} cap${p.caps > 1 ? 's' : ''}` : p.caps > 1 ? `Mezcla ${p.total} gotas y reparte en ${p.caps} caps` : `${p.total} gotas`}</p>
    <span class="badge ${m.cls}">${m.text}</span>
    <div class="cup-actions"><button class="btn small-btn primary-soft" data-ph="where" data-hex="${c.hex}">📍 Dónde va</button>
      <button class="btn small-btn" data-ph="tune" data-hex="${c.hex}">🎚️ Ajustar</button>
      <button class="btn small-btn" data-ph="remove" data-hex="${c.hex}" title="Esta zona no se tatúa (fondo, piel)">🚫 No se pinta</button></div>
  </div>`;
}

function summaryHtml(cols) {
  if (!ready(cols)) return '';
  const inks = new Map();
  for (const c of cols) {
    const r = state.results.get(c.hex);
    if (!r.recipe) continue;
    const p = plan(c, r);
    r.parts.forEach((part, i) => {
      const e = inks.get(part.inkId) || { name: part.name, brand: part.brand, hex: part.hex, drops: 0, colors: [] };
      e.drops += p.drops[i]; e.colors.push(c.hex); inks.set(part.inkId, e);
    });
  }
  const list = [...inks.values()].sort((a, b) => b.drops - a.drops);
  return `<details class="card more"><summary>Total de cada tinta (${list.length} tinta${list.length === 1 ? '' : 's'})</summary>
    <p class="muted small">Suma de las gotas de cada bote entre todos los caps, para saber cuánto vas a gastar.</p>
    <table class="recipe"><thead><tr><th>Tinta</th><th class="num">Gotas en total</th><th>Va en los caps de</th></tr></thead><tbody>
      ${list.map(i => `<tr><td><span class="dot" style="background:${i.hex}"></span>${esc(i.name)}${i.brand ? ` <span class="muted small">${esc(i.brand)}</span>` : ''}</td>
        <td class="num">${i.drops}</td><td>${i.colors.map(h => `<span class="dot sm" style="background:${h}" title="${h}"></span>`).join('')}</td></tr>`).join('')}
    </tbody></table></details>`;
}

function colorCard(c) {
  const r = state.results.get(c.hex);
  const head = `<div class="row"><span class="swatch sq" style="background:${c.hex}"></span>
    <span class="item-text"><strong>${c.manual ? 'Color añadido' : `Color · ${pct(c)}% del diseño`}</strong><span class="muted small">${c.hex.toUpperCase()}${c.isBackground ? ' · fondo' : ''}</span></span>
    <span class="spacer"></span><button class="btn nopaint" data-ph="remove" data-hex="${c.hex}">🚫 No se pinta</button></div>`;
  const id = `ph-${c.hex.slice(1)}`;
  if (!r) return `<article class="card" id="${id}">${head}<p class="muted small">Calculando…</p></article>`;
  if (r.none) return `<article class="card" id="${id}">${head}<p>No se ha encontrado mezcla con tus tintas.</p></article>`;
  const m = matchLabel(r.recipe.deltaE), cap = CAPS[state.cap];
  const p = plan(c, r);
  const single = r.parts.length === 1;
  const perCap = Math.ceil(p.total / p.caps);
  return `<article class="card" id="${id}">${head}
    <div class="swatch-pair" style="margin-top:10px">
      <div class="swatch big" style="background:${c.hex};color:${textOn(c.hex)}">En la foto</div>
      <div class="swatch big" style="background:${r.recipe.predictedHex};color:${textOn(r.recipe.predictedHex)}">Mezcla estimada</div></div>
    <div class="row" style="margin-top:8px"><span class="badge ${m.cls}">${m.text}</span><span class="muted small">ΔE ${r.recipe.deltaE.toFixed(1)}</span></div>
    <div class="caps-line"><span class="caps-n">${p.caps}</span> cap${p.caps === 1 ? '' : 's'} ${cap.label.toLowerCase()}${p.caps === 1 ? '' : 's'}
      <span class="muted small">· ${p.total} gotas${p.caps > 1 && p.total <= p.caps * cap.drops ? ` (≈ ${perCap} por cap)` : ''}</span></div>
    <table class="recipe"><thead><tr><th>Tinta</th><th class="num">%</th><th class="num">Gotas</th></tr></thead><tbody>
      ${r.parts.map((part, i) => `<tr><td><span class="dot" style="background:${part.hex}"></span>${esc(part.name)}${part.brand ? ` <span class="muted small">${esc(part.brand)}</span>` : ''}</td>
        <td class="num">${part.pct} %</td><td class="num">${p.drops[i]}</td></tr>`).join('')}
    </tbody></table>
    ${single ? '<p class="muted small">Tinta directa, sin mezclar.</p>'
      : `<p class="muted small">${p.caps > 1 ? 'Mezcla todo junto en un recipiente y reparte en los caps, así todos salen iguales.' : 'Mezcla bien en el cap antes de usar.'}
         ${p.extra ? ` Se preparan ${p.total} gotas aunque el diseño necesite ~${p.needed}: con menos no se respeta bien la proporción.${p.total > p.caps * cap.drops ? ' Mézclalas en un vaso aparte y llena solo los caps que necesitas; lo que sobre te sirve para otra sesión.' : ''}` : ''}</p>`}
    ${r.recipe.warnings.map(w => `<p class="muted small">⚠️ ${esc(w)}</p>`).join('')}
  </article>`;
}

function refreshResults() {
  const box = document.getElementById('ph-results');
  if (box) box.innerHTML = resultsHtml();
  if (state.view === 'mapa' && state.img) {
    if (state.focus && !visibleColors().some(c => c.hex === state.focus)) state.focus = null;
    const cv = document.getElementById('ph-canvas'); if (cv) drawMap(cv, state.focus);
  }
  renderLegend();
}

function drawImage() {
  const canvas = document.getElementById('ph-canvas');
  if (!canvas) return;
  if (state.view === 'mapa') drawMap(canvas, state.focus);
  else canvas.getContext('2d').putImageData(new ImageData(state.img.data, state.img.width, state.img.height), 0, 0);
  if (!canvas.dataset.bound) { canvas.dataset.bound = '1'; canvas.addEventListener('click', ev => { if (state.view === 'foto' && state.picking) onTap(ev); else showCapAt(ev); }); }
}

// ---------- dónde va cada color ----------
const NO_PAINT = [233, 230, 226];

/** A qué color (índice en la lista de todos los colores) va cada píxel. Se cachea. */
function getLabels() {
  const all = state.palette.concat(state.manual);
  const key = all.map(c => c.hex + (c.isBackground ? 'b' : '')).join(',');
  if (state.labels?.key !== key) {
    const colors = all.map(c => ({ lab: c.lab || hexToOklab(c.hex), isBackground: c.isBackground }));
    state.labels = { key, all, labels: labelPixels(state.img.data, state.img.width, state.img.height, colors), marks: null };
  }
  return state.labels;
}

/** Número de cap (1, 2, …) de cada color de la lista completa, o 0 si no se pinta. */
function capNumbers(all) {
  const vis = visibleColors();
  return all.map(c => vis.indexOf(c) + 1);
}

/**
 * Pinta en `canvas` el mapa de colores (colores planos; lo que no se pinta en gris) o, con `focusHex`, la foto con solo esa zona a color y el resto apagado.
 */
function drawMap(canvas, focusHex, mode = 'mapa') {
  const { width: w, height: h, data } = state.img;
  const L = getLabels();
  const nums = capNumbers(L.all);
  const rgb = L.all.map(c => { const n = parseInt(c.hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; });
  const focus = focusHex ? L.all.findIndex(c => c.hex === focusHex) : -1;
  const out = new ImageData(w, h);
  const o = out.data;
  for (let p = 0, i = 0; p < w * h; p++, i += 4) {
    const l = L.labels[p];
    o[i + 3] = 255;
    if (l < 0) { o[i] = o[i + 1] = o[i + 2] = 0; o[i + 3] = 0; continue; }
    let c;
    if (focus >= 0) {
      if (l === focus) c = mode === 'mapa' ? rgb[l] : [data[i], data[i + 1], data[i + 2]];
      else { const g = (data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11) * 0.28; c = [g, g, g]; }
    } else c = nums[l] ? rgb[l] : NO_PAINT;
    o[i] = c[0]; o[i + 1] = c[1]; o[i + 2] = c[2];
  }
  const ctx = canvas.getContext('2d');
  canvas.width = w; canvas.height = h;
  ctx.putImageData(out, 0, 0);
}

/** Leyenda del mapa: cada cap con su color; al tocarlo se resaltan sus zonas en el mapa. */
function renderLegend() {
  const box = document.getElementById('ph-legend');
  if (!box) return;
  box.hidden = state.view !== 'mapa';
  box.innerHTML = visibleColors().map((c, i) => `<button type="button" class="legend-item" data-ph="focus" data-hex="${c.hex}" aria-pressed="${state.focus === c.hex}">
    <span class="dot" style="background:${c.hex}"></span>Cap ${i + 1}</button>`).join('');
}

let whereDialog;
/** Ventana con la foto y solo las zonas de un color resaltadas. */
function showWhere(hex) {
  const vis = visibleColors();
  let idx = vis.findIndex(c => c.hex === hex);
  if (idx < 0) return;
  if (!whereDialog) { whereDialog = document.createElement('dialog'); whereDialog.className = 'where'; document.body.appendChild(whereDialog); }
  let mode = 'foto';
  const draw = () => {
    const c = vis[idx], r = state.results.get(c.hex);
    const share = pct(c);
    whereDialog.innerHTML = `<div class="where-head"><span class="swatch sq" style="background:${c.hex};width:40px;height:40px"></span>
        <span class="item-text"><strong>Cap ${idx + 1}</strong><span class="muted small">${share}% del diseño${r?.recipe ? ' · ' + r.parts.map(x => esc(x.name)).join(' + ') : ''}</span></span>
        <button class="icon-btn" data-w="close" aria-label="Cerrar">✕</button></div>
      <div class="seg" role="group" style="margin:10px 0"><button type="button" data-w="mode" data-v="foto" aria-pressed="${mode === 'foto'}">Foto</button>
        <button type="button" data-w="mode" data-v="mapa" aria-pressed="${mode === 'mapa'}">Color plano</button></div>
      <canvas class="where-canvas"></canvas>
      <p class="muted small">Lo que está a color es donde va este cap; lo oscuro es el resto.</p>
      <div class="dialog-actions"><button class="btn" data-w="prev" ${idx === 0 ? 'disabled' : ''}>‹ Anterior</button>
        <span class="spacer"></span><button class="btn primary" data-w="next" ${idx === vis.length - 1 ? 'disabled' : ''}>Siguiente ›</button></div>`;
    if (!whereDialog.open) whereDialog.showModal();
    drawMap(whereDialog.querySelector('canvas'), c.hex, mode);
  };
  whereDialog.onclick = e => {
    if (e.target === whereDialog) return whereDialog.close();
    const b = e.target.closest('[data-w]'); if (!b) return;
    if (b.dataset.w === 'close') whereDialog.close();
    if (b.dataset.w === 'prev' && idx > 0) { idx--; draw(); }
    if (b.dataset.w === 'next' && idx < vis.length - 1) { idx++; draw(); }
    if (b.dataset.w === 'mode') { mode = b.dataset.v; draw(); }
  };
  draw();
}

function setPicking(on) {
  state.picking = on;
  const b = document.querySelector('[data-ph="pick"]');
  if (b) { b.setAttribute('aria-pressed', on); b.textContent = on ? 'Toca la foto donde está el color… (cancelar)' : '＋ Añadir color'; }
  document.getElementById('ph-wrap')?.classList.toggle('picking', on);
}

/**
 * Toque normal en la foto (sin «Añadir color»): baja hasta el cap del color de
 * ese punto y lo resalta. Es un «click», así que solo salta con un toque corto:
 * arrastrar para desplazar la página no lo dispara.
 */
function showCapAt(ev) {
  if (!state.img || !state.palette.length) return;
  const canvas = ev.currentTarget, r = canvas.getBoundingClientRect();
  const x = Math.min(state.img.width - 1, Math.max(0, Math.floor((ev.clientX - r.left) * state.img.width / r.width)));
  const y = Math.min(state.img.height - 1, Math.max(0, Math.floor((ev.clientY - r.top) * state.img.height / r.height)));
  const { all, labels } = getLabels();
  const c = all[labels[y * state.img.width + x]];
  if (!c) return;
  if (!visibleColors().includes(c)) { toast(c.isBackground ? 'Eso es fondo: no se pinta' : 'Ese color está en «No se pinta»'); return; }
  flashCup('#cup-' + c.hex.slice(1));
}

function onTap(ev) {
  const canvas = ev.currentTarget, r = canvas.getBoundingClientRect();
  const x = Math.round((ev.clientX - r.left) * canvas.width / r.width), y = Math.round((ev.clientY - r.top) * canvas.height / r.height);
  const hex = sampleAt(state.img.data, state.img.width, state.img.height, x, y, Math.max(2, Math.round(canvas.width / 120)));
  if (state.palette.concat(state.manual).some(c => c.hex === hex && !state.removed.has(hex))) { toast('Ese color ya está en la lista'); return; }
  state.removed.delete(hex);
  // Un color añadido a mano cuenta como un 2 % del diseño para estimar cantidades.
  state.manual.push({ hex, share: 0.02, isBackground: false, manual: true });
  setPicking(false);
  toast(`Color ${hex.toUpperCase()} añadido`);
  computeRecipes();
}

async function loadFile(file) {
  if (!canAnalysePhoto()) {
    toast(`Has usado tus ${PLAN.freePhotosPerMonth} fotos gratis de este mes`);
    location.hash = '#/pro';
    return;
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale)), h = Math.max(1, Math.round(img.naturalHeight * scale));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    state.img = { data: ctx.getImageData(0, 0, w, h).data, width: w, height: h };
    state.name = file.name;
    state.manual = []; state.removed = new Set();
    registerPhotoUse();
    analyse();
  } catch {
    toast('No se ha podido abrir la imagen');
  } finally { URL.revokeObjectURL(url); }
}

function analyse() {
  state.palette = extractPalette(state.img.data, state.img.width, state.img.height, { colors: state.colors });
  state.results = new Map();
  renderPhoto(view);
  computeRecipes();
}

let run = 0;
async function computeRecipes() {
  const my = ++run;
  const inks = INKS;
  state.busy = true; refreshResults();
  for (const c of visibleColors()) {
    if (state.results.has(c.hex)) continue;
    await new Promise(r => setTimeout(r, 0)); // deja respirar a la interfaz entre colores
    if (my !== run) return;
    const res = findRecipes(c.hex, inks, { maxInks: state.maxInks, alternatives: 1 });
    const recipe = res.recipes[0];
    state.results.set(c.hex, recipe ? { recipe, parts: toParts(recipe, inks) } : { none: true });
    refreshResults();
  }
  state.busy = false; refreshResults();
}

function toParts(recipe, inks) {
  const byId = new Map(inks.map(i => [i.id, i]));
  return recipe.components.map(c => {
    const ink = byId.get(c.inkId) || {};
    return { inkId: c.inkId, name: c.name, brand: ink.brand || '', hex: ink.hex, pct: c.percent };
  });
}

// ---------- eventos ----------
document.addEventListener('change', e => {
  if (e.target.id === 'ph-file' && e.target.files[0]) loadFile(e.target.files[0]);
  if (e.target.id === 'ph-colors') setColors(+e.target.value);
  if (e.target.id === 'ph-width') setWidth(+String(e.target.value).replace(',', '.'));
  if (e.target.id === 'ph-cons') setCons(+e.target.value);
});

function setColors(n) {
  state.colors = Math.max(2, Math.min(12, Math.round(n) || 8));
  const inp = document.getElementById('ph-colors'); if (inp) inp.value = state.colors;
  clearTimeout(setColors.t);
  setColors.t = setTimeout(analyse, 250); // espera a que deje de pulsar
}
function setWidth(n) {
  state.widthCm = Math.max(1, Math.min(200, Math.round((n || 10) * 2) / 2));
  saveSettings();
  const inp = document.getElementById('ph-width'); if (inp) inp.value = state.widthCm;
  const size = document.getElementById('ph-size');
  if (size) size.textContent = `≈ ${fmt(state.widthCm)} × ${fmt(Math.round(state.widthCm * state.img.height / state.img.width * 10) / 10)} cm`;
  refreshResults();
}
function setCons(n) {
  state.dropsPer10 = Math.max(1, Math.min(50, Math.round(n) || 5));
  saveSettings();
  const inp = document.getElementById('ph-cons'); if (inp) inp.value = state.dropsPer10;
  refreshResults();
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-ph]');
  if (!el) return;
  switch (el.dataset.ph) {
    case 'colors': setColors(state.colors + +el.dataset.d); break;
    case 'width': setWidth(state.widthCm + +el.dataset.d); break;
    case 'cons': setCons(state.dropsPer10 + +el.dataset.d); break;
    case 'cap':
      state.cap = el.dataset.k; saveSettings();
      el.parentElement.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === el));
      refreshResults(); break;
    case 'max':
      state.maxInks = +el.dataset.n;
      el.parentElement.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === el));
      state.results = new Map(); computeRecipes(); break;
    case 'bg':
      state.includeBg = !state.includeBg; renderPhoto(view); computeRecipes(); break;
    case 'where': showWhere(el.dataset.hex); break;
    case 'focus':
      state.focus = state.focus === el.dataset.hex ? null : el.dataset.hex;
      drawImage(); renderLegend(); break;
    case 'pick': setPicking(!state.picking); break;
    case 'view':
      state.view = el.dataset.v;
      setPicking(false);
      document.querySelector('[data-ph="pick"]').hidden = state.view === 'mapa';
      el.parentElement.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === el));
      document.getElementById('ph-canvas-hint').textContent = state.view === 'mapa' ? 'Toca un cap para ver solo sus zonas; tócalo otra vez para verlo todo. Lo gris claro no se pinta.' : 'Toca la foto para ir al cap de ese color. Para añadir un color que falte, pulsa «＋ Añadir color».';
      drawImage(); renderLegend(); break;
    case 'restore':
      if (el.dataset.bg === 'true') { state.includeBg = true; renderPhoto(view); computeRecipes(); }
      else { state.removed.delete(el.dataset.hex); computeRecipes(); }
      break;
    case 'remove':
      if (state.includeBg && state.palette.find(c => c.hex === el.dataset.hex)?.isBackground) { state.includeBg = false; renderPhoto(view); break; }
      state.removed.add(el.dataset.hex); refreshResults(); toast('Ese color ya no cuenta'); break;
    case 'tune': {
      const r = state.results.get(el.dataset.hex);
      if (!r?.recipe) return;
      const p = plan(visibleColors().find(c => c.hex === el.dataset.hex), r);
      setMix(Object.fromEntries(r.parts.map((x, i) => [x.inkId, p.drops[i]])), el.dataset.hex);
      location.hash = '#/mezcla'; break;
    }
    case 'jump':
      e.preventDefault();
      flashCup(el.getAttribute('href')); break;
  }
});
