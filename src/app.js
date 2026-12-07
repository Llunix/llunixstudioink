import './styles.css';
import { db, uid } from './db.js';
import { esc, toast, DISCLAIMER } from './ui.js';
import { renderPhoto } from './photo.js';


const view = document.getElementById('view');
const dialog = document.getElementById('dialog');

// ---------- utilidades ----------
const normHex = v => { v = String(v || '').trim().replace(/^#?/, '#'); return /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null; };
const byName = (a, b) => a.name.localeCompare(b.name, 'es');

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
      <p class="muted small">Elige una foto (por ejemplo, la tinta pura sobre piel sintética o papel) y toca la zona del color. Se promedia un pequeño círculo.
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
        chosen = '#' + s.map(v => Math.round(v / n).toString(16).padStart(2, '0')).join('');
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
      if (!confirm(`¿Borrar la tinta «${ink.name}»?`)) return;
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
// ---------- copia de seguridad ----------
function backupDialog() {
  openDialog(`<h2>Copia de seguridad</h2>
    <p class="small">Tus tintas se guardan solo en este dispositivo. En iPad/iPhone, Safari puede borrar los datos de webs que no usas en semanas,
    sobre todo si no has añadido la app a la pantalla de inicio. Exporta una copia de vez en cuando.</p>
    <p id="persist-info" class="muted small"></p>
    <div class="list"><button class="btn primary block" data-x="export">⬇️ Exportar copia (archivo .json)</button>
    <label class="btn block" style="margin:0;font-weight:400">⬆️ Importar copia<input type="file" accept="application/json,.json" hidden data-x="import"></label></div>
    <p class="muted small">Al importar se añaden las tintas del archivo; las que tengan el mismo identificador se sustituyen.</p>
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
        closeDialog(); toast(`Importadas ${data.inks?.length || 0} tintas`); route();
      } catch (err) { alert('No se ha podido importar: ' + err.message); }
    };
  });
}

// ---------- acciones ----------
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  switch (el.dataset.action) {
    case 'new-ink': inkForm(); break;
    case 'edit-ink': inkForm(await db.get('inks', el.dataset.id)); break;
    case 'sample-inks':
      for (const [name, hex] of SAMPLE_INKS) await db.put('inks', { id: uid(), name, brand: 'Ejemplo', hex, notes: 'Color genérico de ejemplo. Ajústalo a tu tinta real.', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
      toast('Tintas de ejemplo cargadas'); route(); break;
    case 'open-backup': backupDialog(); break;
  }
});

// ---------- rutas ----------
// La app gira alrededor de la foto; «Mis tintas» es el ajuste que necesita para calcular.
async function route() {
  const [, section = 'foto'] = (location.hash || '#/foto').split('/');
  document.querySelectorAll('.tabbar a').forEach(a => { if (a.dataset.tab === section) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (section === 'tintas') await renderInks();
  else await renderPhoto(view);
}
window.addEventListener('hashchange', () => { route(); window.scrollTo(0, 0); });
route();

// Pide al navegador que no borre los datos (no garantizado, sobre todo en Safari)
navigator.storage?.persist?.().catch(() => {});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(err => console.warn('SW', err)));
}
