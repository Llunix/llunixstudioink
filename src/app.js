import './styles.css';
import { db, uid } from './db.js';
import { initPhoto, renderPhoto } from './photo.js';
import {
  hexToLab, labToHex, solveRecipe, toDrops, matchLabel, deltaE, textOn, rgbToHex,
} from './color.js';

const view = document.getElementById('view');
const dialog = document.getElementById('dialog');

// ---------- utilidades ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const normHex = v => { v = String(v || '').trim().replace(/^#?/, '#'); return /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null; };
const fmtDate = iso => new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
const byName = (a, b) => a.name.localeCompare(b.name, 'es');

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2400);
}

const DISCLAIMER = `<div class="notice" role="note"><strong>Receta orientativa.</strong> Es una aproximación calculada a partir del color de muestra de cada tinta.
  El resultado real depende de los pigmentos, la marca, la dilución, la piel y la técnica. Prueba siempre en piel sintética antes de tatuar.</div>`;

function colorField(name, value = '#888888') {
  return `<div class="color-field" data-color-field="${name}">
    <input type="color" name="${name}" value="${esc(value)}" aria-label="Elegir color">
    <input type="text" name="${name}-hex" value="${esc(value.toUpperCase())}" inputmode="text" maxlength="7" aria-label="Código de color">
    <button type="button" class="btn" data-action="pick-photo" data-target="${name}">📷 Desde una foto</button>
  </div>`;
}

// Sincroniza el selector de color y el campo de texto
document.addEventListener('input', e => {
  const field = e.target.closest('[data-color-field]');
  if (!field) return;
  const [picker, text] = field.querySelectorAll('input');
  if (e.target === picker) text.value = picker.value.toUpperCase();
  else { const h = normHex(text.value); if (h) picker.value = h; }
  field.dispatchEvent(new CustomEvent('colorchange', { bubbles: true, detail: picker.value }));
});
function setColorField(field, hex) {
  const [picker, text] = field.querySelectorAll('input');
  picker.value = hex; text.value = hex.toUpperCase();
  field.dispatchEvent(new CustomEvent('colorchange', { bubbles: true, detail: hex }));
}

function openDialog(html, onReady) {
  dialog.innerHTML = html;
  if (!dialog.open) dialog.showModal();
  onReady?.(dialog);
}
function closeDialog() { if (dialog.open) dialog.close(); }
dialog.addEventListener('click', e => { if (e.target === dialog) closeDialog(); });

// ---------- selector de color desde foto ----------
function pickFromPhoto() {
  return new Promise(resolve => {
    const prev = dialog.open ? { html: dialog.innerHTML, values: snapshotForm(dialog) } : null;
    let chosen = null;
    const html = `<h2>Tomar color de una foto</h2>
      <p class="muted small">Elige una foto (referencia o prueba en piel sintética) y toca la zona del color. Se promedia un pequeño círculo.
      La luz y la cámara cambian el color: usa luz natural y uniforme.</p>
      <input type="file" accept="image/*" id="photo-input" class="btn block">
      <div class="picker-wrap" style="margin-top:12px"><canvas id="photo-canvas" width="10" height="10" hidden></canvas><div class="picker-mark" id="photo-mark"></div></div>
      <div class="row" style="margin-top:12px"><div class="swatch sq" id="photo-swatch" style="background:#333"></div><span id="photo-hex" class="muted">Sin color</span></div>
      <div class="dialog-actions"><button class="btn" data-x="cancel">Cancelar</button><button class="btn primary" data-x="ok" disabled>Usar este color</button></div>`;
    const finish = val => {
      if (prev) { dialog.innerHTML = prev.html; restoreForm(dialog, prev.values); } else closeDialog();
      resolve(val);
    };
    openDialog(html, d => {
      const input = d.querySelector('#photo-input'), canvas = d.querySelector('#photo-canvas'), mark = d.querySelector('#photo-mark');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      input.addEventListener('change', () => {
        const file = input.files[0]; if (!file) return;
        const img = new Image();
        img.onload = () => {
          const scale = Math.min(1, 1200 / Math.max(img.width, img.height));
          canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height); canvas.hidden = false; URL.revokeObjectURL(img.src);
        };
        img.src = URL.createObjectURL(file);
      });
      const sample = ev => {
        const r = canvas.getBoundingClientRect();
        const x = Math.round((ev.clientX - r.left) * canvas.width / r.width), y = Math.round((ev.clientY - r.top) * canvas.height / r.height);
        const rad = Math.max(2, Math.round(canvas.width / 150));
        const data = ctx.getImageData(Math.max(0, x - rad), Math.max(0, y - rad), rad * 2 + 1, rad * 2 + 1).data;
        let s = [0, 0, 0], n = 0;
        for (let i = 0; i < data.length; i += 4) { s[0] += data[i]; s[1] += data[i + 1]; s[2] += data[i + 2]; n++; }
        chosen = rgbToHex(s.map(v => v / n));
        mark.style.display = 'block'; mark.style.left = (ev.clientX - r.left) + 'px'; mark.style.top = (ev.clientY - r.top) + 'px';
        d.querySelector('#photo-swatch').style.background = chosen;
        d.querySelector('#photo-hex').textContent = chosen.toUpperCase();
        d.querySelector('[data-x="ok"]').disabled = false;
      };
      canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); sample(e); });
      canvas.addEventListener('pointermove', e => { if (e.buttons) sample(e); });
      d.querySelector('[data-x="cancel"]').onclick = () => finish(null);
      d.querySelector('[data-x="ok"]').onclick = () => finish(chosen);
    });
  });
}
function snapshotForm(root) { return [...root.querySelectorAll('input,select,textarea')].map(el => (el.type === 'file' ? null : el.value)); }
function restoreForm(root, values) { [...root.querySelectorAll('input,select,textarea')].forEach((el, i) => { if (values[i] != null && el.type !== 'file') el.value = values[i]; }); }

document.addEventListener('click', async e => {
  const btn = e.target.closest('[data-action="pick-photo"]');
  if (!btn) return;
  e.preventDefault();
  const name = btn.dataset.target;
  const hex = await pickFromPhoto();
  const field = document.querySelector(`[data-color-field="${name}"]`);
  if (hex && field) setColorField(field, hex);
});

// ---------- MIS TINTAS ----------
const SAMPLE_INKS = [
  ['Negro', '#151515'], ['Blanco', '#f4f2ec'], ['Rojo', '#c8102e'], ['Amarillo', '#ffcc00'],
  ['Azul', '#1f3f99'], ['Verde', '#118a4a'], ['Marrón', '#6b3e26'], ['Naranja', '#f26b1d'],
];

async function renderInks() {
  const inks = (await db.all('inks')).sort(byName);
  view.innerHTML = `
    <div class="row"><h2>Mis tintas</h2><span class="spacer"></span><button class="btn primary" data-action="new-ink">＋ Añadir tinta</button></div>
    <p class="muted small">Guarda las tintas que tienes. El color de muestra es el que usa la app para calcular: cuanto más fiel (por ejemplo, tomado de una prueba en piel sintética), mejores recetas.</p>
    ${inks.length ? `<div class="grid">${inks.map(i => `
      <button class="ink-item" data-action="edit-ink" data-id="${i.id}">
        <span class="swatch" style="background:${i.hex}"></span>
        <span class="item-text"><strong>${esc(i.name)}</strong><span class="muted small">${esc(i.brand || 'Sin marca')} · ${i.hex.toUpperCase()}</span></span>
      </button>`).join('')}</div>`
    : `<div class="card empty"><div class="big-emoji">🎨</div><p>Todavía no has guardado tintas.</p>
       <div class="row" style="justify-content:center"><button class="btn primary" data-action="new-ink">＋ Añadir tinta</button>
       <button class="btn" data-action="sample-inks">Cargar tintas de ejemplo</button></div>
       <p class="muted small">Las de ejemplo son colores genéricos, no de ninguna marca. Puedes editarlas o borrarlas.</p></div>`}`;
}

function inkForm(ink) {
  const isNew = !ink;
  ink = ink || { name: '', brand: '', hex: '#888888', notes: '' };
  openDialog(`<form method="dialog" id="ink-form">
    <h2>${isNew ? 'Nueva tinta' : 'Editar tinta'}</h2>
    <label for="f-name">Nombre</label><input type="text" id="f-name" name="name" required value="${esc(ink.name)}" placeholder="Ej.: Rojo cereza">
    <label for="f-brand">Marca (opcional)</label><input type="text" id="f-brand" name="brand" value="${esc(ink.brand)}">
    <label>Color de muestra</label>${colorField('hex', ink.hex)}
    <label for="f-notes">Notas</label><textarea id="f-notes" name="notes" placeholder="Lote, opacidad, cómo cicatriza…">${esc(ink.notes)}</textarea>
    <div class="dialog-actions">
      ${isNew ? '' : '<button type="button" class="btn danger" data-x="delete">Borrar</button><span class="spacer"></span>'}
      <button type="button" class="btn" data-x="cancel">Cancelar</button><button class="btn primary" type="submit">Guardar</button>
    </div></form>`, d => {
    const f = d.querySelector('form');
    d.querySelector('[data-x="cancel"]').onclick = closeDialog;
    d.querySelector('[data-x="delete"]')?.addEventListener('click', async () => {
      if (!confirm(`¿Borrar la tinta «${ink.name}»? Las mezclas guardadas la conservan.`)) return;
      await db.remove('inks', ink.id); closeDialog(); toast('Tinta borrada'); route();
    });
    f.onsubmit = async ev => {
      ev.preventDefault();
      const hex = normHex(f['hex-hex'].value) || f.hex.value;
      await db.put('inks', { ...ink, id: ink.id || uid(), name: f.name.value.trim(), brand: f.brand.value.trim(), hex, notes: f.notes.value.trim(), updatedAt: new Date().toISOString(), createdAt: ink.createdAt || new Date().toISOString() });
      closeDialog(); toast('Tinta guardada'); route();
    };
  });
}

// ---------- NUEVA RECETA ----------
const recipeState = { target: '#b5651d', maxInks: 3, drops: 30, excluded: new Set(), results: null };

async function renderRecipe() {
  const inks = (await db.all('inks')).sort(byName);
  if (!inks.length) {
    view.innerHTML = `<h2>Nueva receta</h2>${DISCLAIMER}<div class="card empty"><div class="big-emoji">🧪</div>
      <p>Primero guarda las tintas que tienes.</p><a class="btn primary" href="#/tintas">Ir a Mis tintas</a></div>`;
    return;
  }
  const s = recipeState;
  view.innerHTML = `<h2>Nueva receta</h2>${DISCLAIMER}
  <div class="layout-2">
    <section class="card">
      <label>Color de referencia</label>${colorField('target', s.target)}
      <div class="swatch big" id="target-preview" style="background:${s.target};color:${textOn(s.target)}">Objetivo</div>
      <label>Máximo de tintas en la mezcla</label>
      <div class="seg" role="group" aria-label="Máximo de tintas">${[1, 2, 3].map(n => `<button type="button" data-action="max-inks" data-n="${n}" aria-pressed="${s.maxInks === n}">${n}</button>`).join('')}</div>
      <label>Cantidad total</label>
      <div class="stepper"><button type="button" data-action="drops" data-d="-5" aria-label="Menos gotas">−</button>
        <input type="number" id="drops" min="1" max="500" value="${s.drops}" inputmode="numeric" aria-label="Gotas en total"><button type="button" data-action="drops" data-d="5" aria-label="Más gotas">＋</button><span class="muted">gotas</span></div>
      <label>Tintas que puede usar <span class="muted small">(toca para quitar o poner)</span></label>
      <div class="chips">${inks.map(i => `<button type="button" class="chip" data-action="toggle-ink" data-id="${i.id}" aria-pressed="${!s.excluded.has(i.id)}"><span class="dot" style="background:${i.hex}"></span>${esc(i.name)}</button>`).join('')}</div>
      <button class="btn primary block" style="margin-top:18px" data-action="calc">Calcular receta</button>
    </section>
    <section id="results">${s.results ? resultsHtml(s.results) : '<p class="muted">Elige un color y pulsa «Calcular receta». Verás hasta 3 opciones.</p>'}</section>
  </div>`;
}

function recipeTable(parts, totalDrops) {
  const drops = toDrops(parts, totalDrops);
  const tight = parts.some(p => (p.pct / 100) * totalDrops < 1);
  return `<table class="recipe"><thead><tr><th>Tinta</th><th class="num">%</th><th class="num">Gotas</th></tr></thead><tbody>
    ${parts.map((p, i) => `<tr><td><span class="dot" style="background:${p.hex}"></span>${esc(p.name)}${p.brand ? ` <span class="muted small">${esc(p.brand)}</span>` : ''}</td><td class="num">${p.pct} %</td><td class="num">${drops[i]}</td></tr>`).join('')}
  </tbody></table>${tight ? '<p class="muted small">⚠️ Con tan pocas gotas no se respeta bien la proporción. Sube la cantidad total.</p>' : ''}`;
}

function resultsHtml(results) {
  const s = recipeState;
  if (!results.length) return '<p>No se ha encontrado ninguna combinación. Revisa las tintas seleccionadas.</p>';
  return `<div class="result">${results.map((r, idx) => {
    const m = matchLabel(r.deltaE);
    return `<article class="card"><div class="row"><h3 style="margin:0">Opción ${idx + 1}</h3><span class="badge ${m.cls}">${m.text}</span>
      <span class="muted small">ΔE ${r.deltaE.toFixed(1)}</span></div>
      <div class="swatch-pair" style="margin-top:10px">
        <div class="swatch big" style="background:${s.target};color:${textOn(s.target)}">Objetivo</div>
        <div class="swatch big" style="background:${r.predictedHex};color:${textOn(r.predictedHex)}">Estimado</div></div>
      ${recipeTable(r.parts, s.drops)}
      <button class="btn block" style="margin-top:10px" data-action="save-mix" data-idx="${idx}">💾 Guardar mezcla</button></article>`;
  }).join('')}
  <p class="muted small">ΔE mide la diferencia de color: por debajo de 2 casi no se nota; por encima de 10 es claramente distinto.</p></div>`;
}

async function calculate() {
  const s = recipeState;
  const inks = (await db.all('inks')).filter(i => !s.excluded.has(i.id));
  if (!inks.length) { toast('Selecciona al menos una tinta'); return; }
  s.results = solveRecipe(inks, hexToLab(s.target), { maxInks: s.maxInks });
  document.getElementById('results').innerHTML = resultsHtml(s.results);
  if (matchMedia('(max-width: 899px)').matches) document.getElementById('results').scrollIntoView({ behavior: 'smooth' });
}

function saveMixDialog(result, { target, drops, parentId, correctionNote } = {}) {
  openDialog(`<form id="mix-form"><h2>Guardar mezcla</h2>
    <label for="m-name">Nombre</label><input type="text" id="m-name" name="name" required placeholder="Ej.: Piel tostada para retrato">
    <label for="m-notes">Notas (opcional)</label><textarea id="m-notes" name="notes">${esc(correctionNote || '')}</textarea>
    <div class="dialog-actions"><button type="button" class="btn" data-x="cancel">Cancelar</button><button class="btn primary">Guardar</button></div></form>`, d => {
    d.querySelector('[data-x="cancel"]').onclick = closeDialog;
    d.querySelector('form').onsubmit = async ev => {
      ev.preventDefault();
      const f = ev.target, now = new Date().toISOString();
      const mix = {
        id: uid(), name: f.name.value.trim(), notes: f.notes.value.trim(), targetHex: target, totalDrops: drops,
        parts: result.parts, predictedHex: result.predictedHex, deltaE: result.deltaE, parentId: parentId || null,
        tests: [], createdAt: now, updatedAt: now,
      };
      await db.put('mixes', mix); closeDialog(); toast('Mezcla guardada');
      location.hash = `#/mezclas/${mix.id}`;
    };
  });
}

// ---------- MIS MEZCLAS ----------
async function renderMixes() {
  const mixes = (await db.all('mixes')).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  view.innerHTML = `<h2>Mis mezclas</h2>
    ${mixes.length ? `<div class="list">${mixes.map(m => `
      <a class="mix-item" href="#/mezclas/${m.id}">
        <span class="swatch sq" style="background:${m.targetHex}" title="Objetivo"></span>
        <span class="swatch sq" style="background:${m.tests.at(-1)?.observedHex || m.predictedHex}" title="${m.tests.length ? 'Última prueba' : 'Estimado'}"></span>
        <span class="item-text"><strong>${esc(m.name)}</strong>
        <span class="muted small">${m.parts.map(p => `${esc(p.name)} ${p.pct}%`).join(' · ')}</span>
        <span class="muted small">${m.tests.length} prueba${m.tests.length === 1 ? '' : 's'} · ${fmtDate(m.updatedAt)}</span></span>
      </a>`).join('')}</div>`
    : `<div class="card empty"><div class="big-emoji">📒</div><p>Aún no hay mezclas guardadas.</p><a class="btn primary" href="#/receta">Crear una receta</a></div>`}`;
}

async function renderMix(id) {
  const m = await db.get('mixes', id);
  if (!m) { view.innerHTML = '<p>No se encuentra esta mezcla.</p><a class="btn" href="#/mezclas">Volver</a>'; return; }
  const tLab = hexToLab(m.targetHex);
  const last = m.tests.at(-1);
  const parent = m.parentId ? await db.get('mixes', m.parentId) : null;
  view.innerHTML = `<a href="#/mezclas" class="btn" style="margin-bottom:8px">← Mis mezclas</a>
  <div class="row"><h2 style="margin:0">${esc(m.name)}</h2><span class="spacer"></span><button class="btn" data-action="rename-mix">✏️ Editar</button></div>
  ${parent ? `<p class="muted small">Versión corregida de <a href="#/mezclas/${parent.id}">${esc(parent.name)}</a></p>` : ''}
  ${DISCLAIMER}
  <div class="layout-2">
    <section class="card">
      <div class="swatch-pair">
        <div class="swatch big" style="background:${m.targetHex};color:${textOn(m.targetHex)}">Objetivo</div>
        <div class="swatch big" style="background:${m.predictedHex};color:${textOn(m.predictedHex)}">Estimado</div></div>
      <div class="row" style="margin-top:12px"><span>Cantidad total</span>
        <div class="stepper"><button type="button" data-action="mix-drops" data-d="-5" aria-label="Menos gotas">−</button>
        <input type="number" id="mix-drops" min="1" max="500" value="${m.totalDrops}" inputmode="numeric" aria-label="Gotas en total"><button type="button" data-action="mix-drops" data-d="5" aria-label="Más gotas">＋</button><span class="muted">gotas</span></div></div>
      <div id="mix-table">${recipeTable(m.parts, m.totalDrops)}</div>
      ${m.notes ? `<h3>Notas</h3><p style="white-space:pre-wrap">${esc(m.notes)}</p>` : ''}
      <p class="muted small">Creada el ${fmtDate(m.createdAt)}</p>
      <button class="btn danger" data-action="delete-mix">Borrar mezcla</button>
    </section>
    <section>
      <div class="row"><h3 style="margin:0">Pruebas en piel sintética</h3><span class="spacer"></span><button class="btn primary" data-action="add-test">＋ Añadir prueba</button></div>
      <p class="muted small">Tatúa la mezcla en piel sintética, saca una foto con buena luz y registra el color que sale. Con eso la app puede proponerte una receta corregida.</p>
      ${m.tests.length ? `<div class="list">${m.tests.slice().reverse().map(t => {
        const d = deltaE(hexToLab(t.observedHex), tLab), lab = matchLabel(d);
        return `<div class="test" style="border-left-color:${t.observedHex}"><div class="row">
          <span class="swatch sq" style="background:${t.observedHex};width:40px;height:40px"></span>
          <span class="item-text"><strong>${fmtDate(t.date)} · ${esc(t.stage)}</strong><span class="small"><span class="badge ${lab.cls}">${lab.text}</span> <span class="muted">ΔE ${d.toFixed(1)} respecto al objetivo</span></span></span>
          <span class="spacer"></span><button class="icon-btn" data-action="delete-test" data-test="${t.id}" aria-label="Borrar prueba">🗑</button></div>
          ${t.technique ? `<div class="small muted">Técnica: ${esc(t.technique)}</div>` : ''}${t.notes ? `<div class="small" style="white-space:pre-wrap">${esc(t.notes)}</div>` : ''}</div>`;
      }).join('')}</div>
      <div class="card" style="margin-top:12px"><h3 style="margin-top:0">Calibrar</h3>
        <p class="small">La última prueba ha salido ${describeShift(hexToLab(m.predictedHex), hexToLab(last.observedHex))} de lo estimado. Puedo buscar una receta que compense esa desviación.</p>
        <button class="btn primary block" data-action="calibrate">Proponer receta corregida</button><div id="calib"></div></div>`
      : '<div class="card empty"><p class="muted">Todavía no hay pruebas.</p></div>'}
    </section>
  </div>`;
  view.dataset.mixId = m.id;
}

function describeShift(pred, obs) {
  const [dL, da, db_] = [obs[0] - pred[0], obs[1] - pred[1], obs[2] - pred[2]];
  const bits = [];
  if (Math.abs(dL) >= 3) bits.push(dL > 0 ? 'más clara' : 'más oscura');
  if (Math.abs(da) >= 3) bits.push(da > 0 ? 'más rojiza' : 'más verdosa');
  if (Math.abs(db_) >= 3) bits.push(db_ > 0 ? 'más amarillenta' : 'más azulada');
  return bits.length ? bits.join(', ') : 'muy parecida';
}

function addTestDialog(m) {
  const today = new Date().toISOString().slice(0, 10);
  openDialog(`<form id="test-form"><h2>Nueva prueba</h2>
    <label>Color obtenido</label>${colorField('observed', m.predictedHex)}
    <label for="t-date">Fecha</label><input type="text" id="t-date" name="date" value="${today}" placeholder="AAAA-MM-DD" inputmode="numeric">
    <label for="t-stage">Estado</label><select id="t-stage" name="stage">
      <option>Recién hecha</option><option>Tras limpiar (24 h)</option><option>Tras 1 semana</option><option>Otro</option></select>
    <label for="t-tech">Técnica / aguja (opcional)</label><input type="text" id="t-tech" name="technique" placeholder="Ej.: 7RM, pasadas suaves">
    <label for="t-notes">Notas</label><textarea id="t-notes" name="notes"></textarea>
    <div class="dialog-actions"><button type="button" class="btn" data-x="cancel">Cancelar</button><button class="btn primary">Guardar prueba</button></div></form>`, d => {
    d.querySelector('[data-x="cancel"]').onclick = closeDialog;
    d.querySelector('form').onsubmit = async ev => {
      ev.preventDefault();
      const f = ev.target;
      const date = /^\d{4}-\d{2}-\d{2}$/.test(f.date.value) ? new Date(f.date.value + 'T12:00:00').toISOString() : new Date().toISOString();
      m.tests.push({ id: uid(), date, observedHex: normHex(f['observed-hex'].value) || f.observed.value, stage: f.stage.value, technique: f.technique.value.trim(), notes: f.notes.value.trim() });
      m.updatedAt = new Date().toISOString();
      await db.put('mixes', m); closeDialog(); toast('Prueba guardada'); route();
    };
  });
}

/**
 * Calibración (suposición del prototipo): la diferencia entre lo estimado y lo observado
 * se trata como un sesgo constante. Se apunta a objetivo − sesgo para compensarlo.
 */
async function calibrate(m) {
  const last = m.tests.at(-1);
  const T = hexToLab(m.targetHex), P = hexToLab(m.predictedHex), O = hexToLab(last.observedHex);
  const aim = T.map((t, i) => t - (O[i] - P[i]));
  const inksNow = await db.all('inks');
  const ids = new Set(inksNow.map(i => i.id));
  // Usa las tintas actuales y, si alguna de la mezcla ya no existe, su copia guardada
  const pool = inksNow.concat(m.parts.filter(p => !ids.has(p.inkId)).map(p => ({ id: p.inkId, name: p.name, brand: p.brand, hex: p.hex })));
  const [best] = solveRecipe(pool, aim, { maxInks: Math.max(3, m.parts.length) });
  const box = document.getElementById('calib');
  if (!best) { box.innerHTML = '<p>No se ha encontrado una corrección.</p>'; return; }
  // El "estimado" de la nueva receta incluye el mismo sesgo observado
  const expected = labToHex(hexToLab(best.predictedHex).map((v, i) => v + (O[i] - P[i])));
  const corrected = { ...best, predictedHex: expected, deltaE: deltaE(hexToLab(expected), T) };
  box.innerHTML = `<h3>Receta corregida</h3>
    <div class="swatch-pair"><div class="swatch big" style="background:${m.targetHex};color:${textOn(m.targetHex)}">Objetivo</div>
    <div class="swatch big" style="background:${expected};color:${textOn(expected)}">Esperado en piel</div></div>
    ${recipeTable(best.parts, m.totalDrops)}
    <p class="muted small">Corrección aproximada basada en tu última prueba. Vuelve a probarla en piel sintética.</p>
    <button class="btn block" data-action="save-corrected">💾 Guardar como nueva versión</button>`;
  calibrate.pending = { result: corrected, target: m.targetHex, drops: m.totalDrops, parentId: m.id, correctionNote: `Corrección de «${m.name}» según la prueba del ${fmtDate(last.date)}.` };
}

// ---------- copia de seguridad ----------
function backupDialog() {
  openDialog(`<h2>Copia de seguridad</h2>
    <p class="small">Tus tintas y mezclas se guardan solo en este dispositivo. En iPad/iPhone, Safari puede borrar los datos de webs que no usas en semanas,
    sobre todo si no has añadido la app a la pantalla de inicio. Exporta una copia de vez en cuando.</p>
    <p id="persist-info" class="muted small"></p>
    <div class="list"><button class="btn primary block" data-x="export">⬇️ Exportar copia (archivo .json)</button>
    <label class="btn block" style="margin:0;font-weight:400">⬆️ Importar copia<input type="file" accept="application/json,.json" hidden data-x="import"></label></div>
    <p class="muted small">Al importar se añaden las tintas y mezclas del archivo; las que tengan el mismo identificador se sustituyen.</p>
    <div class="dialog-actions"><button class="btn" data-x="close">Cerrar</button></div>`, async d => {
    d.querySelector('[data-x="close"]').onclick = closeDialog;
    const info = d.querySelector('#persist-info');
    if (navigator.storage?.persisted) info.textContent = (await navigator.storage.persisted())
      ? 'Este navegador ha marcado los datos como persistentes.' : 'El navegador puede borrar los datos si le falta espacio.';
    d.querySelector('[data-x="export"]').onclick = async () => {
      const data = await db.exportAll();
      const name = `llunix-studio-ink-${new Date().toISOString().slice(0, 10)}.json`;
      const file = new File([JSON.stringify(data, null, 2)], name, { type: 'application/json' });
      if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
        try { await navigator.share({ files: [file], title: 'Copia Llunix Studio Ink' }); return; } catch (err) { if (err.name === 'AbortError') return; }
      }
      const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      toast('Copia exportada');
    };
    d.querySelector('[data-x="import"]').onchange = async ev => {
      const file = ev.target.files[0]; if (!file) return;
      try {
        const data = JSON.parse(await file.text());
        await db.importAll(data, 'merge');
        closeDialog(); toast(`Importadas ${data.inks?.length || 0} tintas y ${data.mixes?.length || 0} mezclas`); route();
      } catch (err) { alert('No se ha podido importar: ' + err.message); }
    };
  });
}

// ---------- acciones ----------
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const a = el.dataset.action, s = recipeState;
  switch (a) {
    case 'new-ink': inkForm(); break;
    case 'edit-ink': inkForm(await db.get('inks', el.dataset.id)); break;
    case 'sample-inks':
      for (const [name, hex] of SAMPLE_INKS) await db.put('inks', { id: uid(), name, brand: 'Ejemplo', hex, notes: 'Color genérico de ejemplo. Ajústalo a tu tinta real.', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
      toast('Tintas de ejemplo cargadas'); route(); break;
    case 'max-inks': s.maxInks = +el.dataset.n; el.parentElement.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === el)); break;
    case 'drops': {
      const inp = document.getElementById('drops'); s.drops = Math.max(1, Math.min(500, (+inp.value || 0) + +el.dataset.d)); inp.value = s.drops;
      if (s.results) document.getElementById('results').innerHTML = resultsHtml(s.results); break;
    }
    case 'toggle-ink': {
      const id = el.dataset.id; s.excluded.has(id) ? s.excluded.delete(id) : s.excluded.add(id);
      el.setAttribute('aria-pressed', !s.excluded.has(id)); break;
    }
    case 'calc': calculate(); break;
    case 'save-mix': saveMixDialog(s.results[+el.dataset.idx], { target: s.target, drops: s.drops }); break;
    case 'open-backup': backupDialog(); break;
    case 'add-test': addTestDialog(await db.get('mixes', view.dataset.mixId)); break;
    case 'calibrate': calibrate(await db.get('mixes', view.dataset.mixId)); break;
    case 'save-corrected': { const p = calibrate.pending; saveMixDialog(p.result, p); break; }
    case 'mix-drops': updateMixDrops((+document.getElementById('mix-drops').value || 0) + +el.dataset.d); break;
    case 'delete-test': {
      if (!confirm('¿Borrar esta prueba?')) return;
      const m = await db.get('mixes', view.dataset.mixId); m.tests = m.tests.filter(t => t.id !== el.dataset.test);
      await db.put('mixes', m); route(); break;
    }
    case 'delete-mix': {
      if (!confirm('¿Borrar esta mezcla y sus pruebas?')) return;
      await db.remove('mixes', view.dataset.mixId); toast('Mezcla borrada'); location.hash = '#/mezclas'; break;
    }
    case 'rename-mix': {
      const m = await db.get('mixes', view.dataset.mixId);
      openDialog(`<form><h2>Editar mezcla</h2><label for="r-name">Nombre</label><input type="text" id="r-name" name="name" required value="${esc(m.name)}">
        <label for="r-notes">Notas</label><textarea id="r-notes" name="notes">${esc(m.notes)}</textarea>
        <div class="dialog-actions"><button type="button" class="btn" data-x="cancel">Cancelar</button><button class="btn primary">Guardar</button></div></form>`, d => {
        d.querySelector('[data-x="cancel"]').onclick = closeDialog;
        d.querySelector('form').onsubmit = async ev => {
          ev.preventDefault(); m.name = ev.target.name.value.trim(); m.notes = ev.target.notes.value.trim(); m.updatedAt = new Date().toISOString();
          await db.put('mixes', m); closeDialog(); route();
        };
      });
      break;
    }
  }
});

document.addEventListener('change', e => {
  if (e.target.id === 'drops') { recipeState.drops = Math.max(1, Math.min(500, +e.target.value || 30)); if (recipeState.results) document.getElementById('results').innerHTML = resultsHtml(recipeState.results); }
  if (e.target.id === 'mix-drops') updateMixDrops(+e.target.value || 30);
});
async function updateMixDrops(n) {
  const m = await db.get('mixes', view.dataset.mixId);
  m.totalDrops = Math.max(1, Math.min(500, n)); document.getElementById('mix-drops').value = m.totalDrops;
  await db.put('mixes', m); document.getElementById('mix-table').innerHTML = recipeTable(m.parts, m.totalDrops);
}
view.addEventListener('colorchange', e => {
  if (!e.target.matches('[data-color-field="target"]')) return;
  recipeState.target = e.detail; recipeState.results = null;
  const p = document.getElementById('target-preview'); p.style.background = e.detail; p.style.color = textOn(e.detail);
  document.getElementById('results').innerHTML = '<p class="muted">Pulsa «Calcular receta» para ver las opciones.</p>';
});

// ---------- rutas ----------
async function route() {
  const [, section = 'tintas', id] = (location.hash || '#/tintas').split('/');
  document.querySelectorAll('.tabbar a').forEach(a => { if (a.dataset.tab === section) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (section === 'receta') await renderRecipe();
  else if (section === 'foto') await renderPhoto(view);
  else if (section === 'mezclas') await (id ? renderMix(id) : renderMixes());
  else await renderInks();
}
window.addEventListener('hashchange', () => { route(); window.scrollTo(0, 0); });
initPhoto({ db, esc, toast, textOn, matchLabel, recipeTable, saveMixDialog, DISCLAIMER, rerender: route });
route();

// Pide al navegador que no borre los datos (no garantizado, sobre todo en Safari)
navigator.storage?.persist?.().catch(() => {});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(err => console.warn('SW', err)));
}

