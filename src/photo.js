// Pantalla «Desde foto»: carga una imagen, saca sus colores principales y
// propone una mezcla para cada uno con las tintas guardadas.
import { extractPalette, sampleAt, findRecipes } from './engine/index.ts';

const MAX_SIDE = 800; // se reduce la foto para analizarla rápido en móvil

const state = {
  name: '',          // nombre del archivo
  img: null,         // { data, width, height, url }
  colors: 8,
  maxInks: 3,
  includeBg: false,
  palette: [],       // [{ hex, share, isBackground, manual }]
  manual: [],        // colores añadidos tocando la foto
  removed: new Set(),
  results: new Map(), // hex -> { recipe, parts } | { none: true }
  busy: false,
};

let h; // utilidades de app.js

export function initPhoto(helpers) { h = helpers; }

export async function renderPhoto(view) {
  const inks = await h.db.all('inks');
  if (!inks.length) {
    view.innerHTML = `<h2>Mezclas desde una foto</h2>${h.DISCLAIMER}<div class="card empty"><div class="big-emoji">📷</div>
      <p>Primero guarda las tintas que tienes: las mezclas se calculan con ellas.</p><a class="btn primary" href="#/tintas">Ir a Mis tintas</a></div>`;
    return;
  }
  view.innerHTML = `<h2>Mezclas desde una foto</h2>${h.DISCLAIMER}
  <div class="layout-2">
    <section class="card">
      <label class="btn primary block photo-pick">📷 ${state.img ? 'Cambiar foto' : 'Elegir o hacer una foto'}
        <input type="file" accept="image/*" id="ph-file" hidden></label>
      <p class="muted small">Mejor el diseño original (archivo o dibujo escaneado). Si es una foto, con luz uniforme, sin sombras ni reflejos.</p>
      ${state.img ? `
        <div class="picker-wrap" id="ph-wrap"><canvas id="ph-canvas" width="${state.img.width}" height="${state.img.height}"></canvas></div>
        <p class="muted small">Toca la foto para añadir un color que falte.</p>
        <label>Número de colores</label>
        <div class="stepper"><button type="button" data-ph="colors" data-d="-1" aria-label="Menos colores">−</button>
          <input type="number" id="ph-colors" min="2" max="12" value="${state.colors}" inputmode="numeric" aria-label="Número de colores">
          <button type="button" data-ph="colors" data-d="1" aria-label="Más colores">＋</button></div>
        <label>Máximo de tintas por mezcla</label>
        <div class="seg" role="group" aria-label="Máximo de tintas">${[1, 2, 3].map(n => `<button type="button" data-ph="max" data-n="${n}" aria-pressed="${state.maxInks === n}">${n}</button>`).join('')}</div>
        <label>Fondo</label>
        <button type="button" class="chip" data-ph="bg" aria-pressed="${state.includeBg}"><span class="dot" style="background:${bgHex() || '#fff'}"></span>${state.includeBg ? 'Incluir el color de fondo' : 'Ignorar el color de fondo'}</button>`
      : ''}
    </section>
    <section id="ph-results">${resultsHtml()}</section>
  </div>`;
  if (state.img) drawImage();
}

function bgHex() { return state.palette.find(c => c.isBackground)?.hex; }

function visibleColors() {
  return state.palette.concat(state.manual)
    .filter(c => !state.removed.has(c.hex) && (state.includeBg || !c.isBackground));
}

// Proporción respecto a los colores mostrados (sin el fondo si se ignora).
function pct(c) {
  const tot = visibleColors().reduce((a, x) => a + (x.share || 0), 0) || 1;
  return Math.max(1, Math.round((c.share / tot) * 100));
}

function resultsHtml() {
  if (!state.img) return '<div class="card empty"><div class="big-emoji">🖼️</div><p class="muted">Elige una foto o un diseño y verás sus colores principales con una mezcla orientativa para cada uno.</p></div>';
  const cols = visibleColors();
  if (!cols.length) return '<p class="muted">No hay colores. Sube el número de colores o toca la foto para añadir uno.</p>';
  return `<div class="ph-strip" role="list" aria-label="Paleta de la foto">${cols.map(c => `
      <a role="listitem" href="#ph-${c.hex.slice(1)}" data-ph="jump" class="ph-chip" style="background:${c.hex};color:${h.textOn(c.hex)};flex-grow:${Math.max(4, Math.round((c.share || 0.03) * 100))}">
        ${c.manual ? '✋' : pct(c) + '%'}</a>`).join('')}</div>
    ${state.busy ? '<p class="muted">Calculando mezclas…</p>' : ''}
    <div class="result">${cols.map(colorCard).join('')}</div>
    <p class="muted small">ΔE mide la diferencia entre el color de la foto y la mezcla estimada: por debajo de 2 casi no se nota; por encima de 10 es claramente distinto.
    El porcentaje de cada color es cuánto ocupa en el diseño (sin el fondo, salvo que lo incluyas): sirve para calcular cuánta mezcla preparar.</p>`;
}

function colorCard(c) {
  const r = state.results.get(c.hex);
  const head = `<div class="row"><span class="swatch sq" style="background:${c.hex}"></span>
    <span class="item-text"><strong>${c.hex.toUpperCase()}</strong><span class="muted small">${c.manual ? 'Añadido a mano' : `Ocupa ~${pct(c)}% ${state.includeBg ? 'de la imagen' : 'del diseño'}`}${c.isBackground ? ' · fondo' : ''}</span></span>
    <span class="spacer"></span><button class="icon-btn" data-ph="remove" data-hex="${c.hex}" aria-label="Quitar este color">✕</button></div>`;
  if (!r) return `<article class="card" id="ph-${c.hex.slice(1)}">${head}<p class="muted small">Calculando…</p></article>`;
  if (r.none) return `<article class="card" id="ph-${c.hex.slice(1)}">${head}<p>No se ha encontrado mezcla con tus tintas.</p></article>`;
  const m = h.matchLabel(r.recipe.deltaE);
  return `<article class="card" id="ph-${c.hex.slice(1)}">${head}
    <div class="swatch-pair" style="margin-top:10px">
      <div class="swatch big" style="background:${c.hex};color:${h.textOn(c.hex)}">En la foto</div>
      <div class="swatch big" style="background:${r.recipe.predictedHex};color:${h.textOn(r.recipe.predictedHex)}">Mezcla estimada</div></div>
    <div class="row" style="margin-top:8px"><span class="badge ${m.cls}">${m.text}</span><span class="muted small">ΔE ${r.recipe.deltaE.toFixed(1)}</span></div>
    ${h.recipeTable(r.parts, r.recipe.totalDrops)}
    ${r.recipe.warnings.map(w => `<p class="muted small">⚠️ ${h.esc(w)}</p>`).join('')}
    <button class="btn block" style="margin-top:10px" data-ph="save" data-hex="${c.hex}">💾 Guardar mezcla</button></article>`;
}

function refreshResults() {
  const box = document.getElementById('ph-results');
  if (box) box.innerHTML = resultsHtml();
}

function drawImage() {
  const canvas = document.getElementById('ph-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  ctx.putImageData(new ImageData(state.img.data, state.img.width, state.img.height), 0, 0);
  canvas.addEventListener('pointerdown', onTap);
}

function onTap(ev) {
  const canvas = ev.currentTarget, r = canvas.getBoundingClientRect();
  const x = Math.round((ev.clientX - r.left) * canvas.width / r.width), y = Math.round((ev.clientY - r.top) * canvas.height / r.height);
  const hex = sampleAt(state.img.data, state.img.width, state.img.height, x, y, Math.max(2, Math.round(canvas.width / 120)));
  if (state.palette.concat(state.manual).some(c => c.hex === hex && !state.removed.has(hex))) { h.toast('Ese color ya está en la lista'); return; }
  state.removed.delete(hex);
  state.manual.push({ hex, share: 0, isBackground: false, manual: true });
  h.toast(`Color ${hex.toUpperCase()} añadido`);
  computeRecipes().then(() => document.getElementById(`ph-${hex.slice(1)}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
}

async function loadFile(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale)), hgt = Math.max(1, Math.round(img.naturalHeight * scale));
    const c = document.createElement('canvas'); c.width = w; c.height = hgt;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, hgt);
    state.img = { data: ctx.getImageData(0, 0, w, hgt).data, width: w, height: hgt };
    state.name = file.name;
    state.manual = []; state.removed = new Set();
    analyse();
  } catch {
    h.toast('No se ha podido abrir la imagen');
  } finally { URL.revokeObjectURL(url); }
}

function analyse() {
  state.palette = extractPalette(state.img.data, state.img.width, state.img.height, { colors: state.colors });
  state.results = new Map();
  h.rerender();
  computeRecipes();
}

let run = 0;
async function computeRecipes() {
  const my = ++run;
  const inks = await h.db.all('inks');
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

// Convierte la receta del motor al formato de mezcla que guarda la app.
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
});

function setColors(n) {
  state.colors = Math.max(2, Math.min(12, Math.round(n) || 8));
  const inp = document.getElementById('ph-colors'); if (inp) inp.value = state.colors;
  clearTimeout(setColors.t);
  setColors.t = setTimeout(analyse, 250); // espera a que deje de pulsar
}

document.addEventListener('click', e => {
  const el = e.target.closest('[data-ph]');
  if (!el) return;
  switch (el.dataset.ph) {
    case 'colors': setColors(state.colors + +el.dataset.d); break;
    case 'max':
      state.maxInks = +el.dataset.n;
      el.parentElement.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === el));
      state.results = new Map(); computeRecipes(); break;
    case 'bg':
      state.includeBg = !state.includeBg; h.rerender(); computeRecipes(); break;
    case 'remove':
      state.removed.add(el.dataset.hex); state.manual = state.manual.filter(c => c.hex !== el.dataset.hex); refreshResults(); break;
    case 'jump': {
      e.preventDefault();
      document.querySelector(el.getAttribute('href'))?.scrollIntoView({ behavior: 'smooth', block: 'center' }); break;
    }
    case 'save': {
      const r = state.results.get(el.dataset.hex);
      if (!r?.recipe) return;
      h.saveMixDialog({ parts: r.parts, predictedHex: r.recipe.predictedHex, deltaE: r.recipe.deltaE },
        { target: el.dataset.hex, drops: r.recipe.totalDrops, correctionNote: state.name ? `Color sacado de la foto «${state.name}».` : '' });
      break;
    }
  }
});
