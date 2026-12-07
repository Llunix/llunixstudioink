// «Crear mezcla»: mueves un deslizador por tinta (en gotas o en %) y ves al
// momento cómo se llena el cap y qué color sale, con el mismo motor de mezcla
// que usa «Desde foto».
import { inkModelFromHex, mixHex, apportion, hexToOklab, deltaE } from './engine/index.ts';
import { INKS } from './inks.js';
import { esc, textOn, matchLabel, DISCLAIMER } from './ui.js';

const MODELS = Object.fromEntries(INKS.map(i => [i.id, inkModelFromHex(i.hex)]));
const MAX_DROPS = 30;

const saved = JSON.parse(localStorage.getItem('mixer') || 'null');
const state = saved || { mode: 'gotas', total: 20, w: { rojo: 6, blanco: 4 }, ref: null };
const persist = () => localStorage.setItem('mixer', JSON.stringify(state));

/** Carga una mezcla (gotas por tinta) desde otra pantalla, p. ej. un cap de «Desde foto». */
export function setMix(drops, refHex = null) {
  state.mode = 'gotas';
  state.w = { ...drops };
  state.ref = refHex;
  persist();
}

const active = () => INKS.filter(i => (state.w[i.id] || 0) > 0);

/** Gotas reales de cada tinta activa. */
function drops() {
  const act = active();
  if (state.mode === 'gotas') return act.map(i => Math.round(state.w[i.id]));
  return act.length ? apportion(act.map(i => state.w[i.id]), Math.max(state.total, act.length)) : [];
}
function percents() {
  const act = active();
  return act.length ? apportion(act.map(i => state.w[i.id]), 100) : [];
}

export function renderMixer(view) {
  const maxDrops = Math.max(MAX_DROPS, ...Object.values(state.w).map(v => Math.ceil(v)));
  view.innerHTML = `<h2>Crear mezcla</h2>${DISCLAIMER}
  <div class="layout-2 mixer">
    <section class="card">
      <div class="row"><div class="seg" role="group" aria-label="Medir en">
        <button type="button" data-mx="mode" data-v="gotas" aria-pressed="${state.mode === 'gotas'}">Gotas</button>
        <button type="button" data-mx="mode" data-v="pct" aria-pressed="${state.mode === 'pct'}">%</button></div>
        <span class="spacer"></span><button type="button" class="btn" data-mx="clear">Vaciar</button></div>
      <div id="mx-total" ${state.mode === 'pct' ? '' : 'hidden'}>
        <label>Total de la mezcla</label>
        <div class="stepper"><button type="button" data-mx="total" data-d="-5" aria-label="Menos gotas">−</button>
          <input type="number" id="mx-total-n" min="1" max="200" value="${state.total}" inputmode="numeric" aria-label="Gotas en total">
          <button type="button" data-mx="total" data-d="5" aria-label="Más gotas">＋</button><span class="muted">gotas</span></div>
      </div>
      <div class="sliders">${INKS.map(i => `
        <div class="slider-row">
          <label for="mx-${i.id}"><span class="dot" style="background:${i.hex}"></span>${esc(i.name)}</label>
          <input type="range" id="mx-${i.id}" data-ink="${i.id}" min="0" max="${state.mode === 'gotas' ? maxDrops : 100}" step="1"
            value="${Math.round(state.w[i.id] || 0)}" style="--ink:${i.hex}">
          <output id="mx-out-${i.id}" for="mx-${i.id}"></output>
        </div>`).join('')}</div>
      <p class="muted small">Tintas genéricas de la paleta base. ${state.mode === 'pct' ? 'En %, al subir una tinta las demás bajan para que todo sume 100.' : 'Cada deslizador son las gotas de esa tinta en el cap.'}</p>
    </section>
    <section class="card mx-preview" id="mx-preview"></section>
  </div>`;
  update();
}

function update() {
  const act = active(), d = drops(), p = percents();
  // Valores junto a cada deslizador
  for (const i of INKS) {
    const k = act.indexOf(i);
    const out = document.getElementById(`mx-out-${i.id}`);
    if (out) out.innerHTML = k < 0 ? '<span class="muted">—</span>' : `<strong>${d[k]}</strong> <small>gota${d[k] === 1 ? '' : 's'}</small><br><small class="muted">${p[k]} %</small>`;
  }
  const box = document.getElementById('mx-preview');
  if (!box) return;
  if (!act.length) {
    box.innerHTML = `<div class="cup-big"><div class="cup" aria-hidden="true"><div class="cup-fill"></div></div></div>
      <p class="muted" style="text-align:center">Sube alguna tinta para empezar.</p>`;
    return;
  }
  const result = mixHex(act.map(i => MODELS[i.id]), d);
  const total = d.reduce((a, b) => a + b, 0);
  const ref = state.ref;
  const dE = ref ? deltaE(hexToOklab(result), hexToOklab(ref)) : null;
  const m = dE != null ? matchLabel(dE) : null;
  box.innerHTML = `
    <div class="mx-result">
      <div class="mx-circle" style="background:${result};color:${textOn(result)}"><span>Sale este color</span><strong>${result.toUpperCase()}</strong></div>
      ${ref ? `<div class="mx-ref"><span class="cup-color sm" style="background:${ref}"></span><span class="small">Color de la foto<br>
        <span class="badge ${m.cls}">${m.text}</span> <span class="muted">ΔE ${dE.toFixed(1)}</span></span>
        <button class="icon-btn sm" data-mx="noref" aria-label="Quitar color de la foto">✕</button></div>` : ''}
    </div>
    <div class="cup-big"><div class="cup" aria-hidden="true"><div class="cup-fill">${act.map((i, k) =>
      `<div class="seg-ink" style="background:${i.hex};flex-grow:${Math.max(p[k], 3)}"></div>`).join('')}</div></div></div>
    <ul class="cup-legend">${act.map((i, k) => `<li><span class="dot" style="background:${i.hex}"></span><span class="nm">${esc(i.name)}</span>
      <span class="pc">${p[k]}%</span><span class="gt">${d[k]} <small>gota${d[k] === 1 ? '' : 's'}</small></span></li>`).join('')}</ul>
    <p class="cup-foot">Total: <strong>${total}</strong> gotas</p>`;
}

// ---------- eventos ----------
document.addEventListener('input', e => {
  const id = e.target.dataset?.ink;
  if (!id || !e.target.closest('.sliders')) return;
  const v = +e.target.value;
  if (state.mode === 'gotas') {
    state.w[id] = v;
  } else {
    // En %, las demás tintas se reparten proporcionalmente el resto hasta 100.
    const others = INKS.filter(i => i.id !== id);
    const sum = others.reduce((a, i) => a + (state.w[i.id] || 0), 0);
    state.w[id] = v;
    if (sum > 0) for (const i of others) {
      state.w[i.id] = (state.w[i.id] || 0) * (100 - v) / sum;
      const el = document.getElementById(`mx-${i.id}`); if (el) el.value = Math.round(state.w[i.id]);
    }
  }
  persist(); update();
});

document.addEventListener('change', e => {
  if (e.target.id === 'mx-total-n') { state.total = Math.max(1, Math.min(200, +e.target.value || 20)); persist(); update(); }
});

document.addEventListener('click', e => {
  const el = e.target.closest('[data-mx]');
  if (!el) return;
  const view = document.getElementById('view');
  switch (el.dataset.mx) {
    case 'mode': {
      const to = el.dataset.v;
      if (to === state.mode) return;
      if (to === 'pct') {
        const d = drops(), act = active();
        state.total = Math.max(1, d.reduce((a, b) => a + b, 0) || 20);
        const p = percents();
        state.w = Object.fromEntries(act.map((i, k) => [i.id, p[k]]));
      } else {
        const d = drops(), act = active();
        state.w = Object.fromEntries(act.map((i, k) => [i.id, Math.min(MAX_DROPS, d[k])]));
      }
      state.mode = to; persist(); renderMixer(view); break;
    }
    case 'total': {
      state.total = Math.max(1, Math.min(200, state.total + +el.dataset.d));
      document.getElementById('mx-total-n').value = state.total; persist(); update(); break;
    }
    case 'clear': state.w = {}; state.ref = null; persist(); renderMixer(view); break;
    case 'noref': state.ref = null; persist(); update(); break;
  }
});
