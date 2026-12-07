// Utilidades de interfaz compartidas.
import { hexToOklab } from './engine/index.ts';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2400);
}

/** Color de texto legible sobre un fondo. */
export const textOn = hex => (hexToOklab(hex)[0] > 0.68 ? '#111' : '#fff');

export function matchLabel(d) {
  if (d < 2) return { text: 'Muy cercano', cls: 'good' };
  if (d < 5) return { text: 'Cercano', cls: 'ok' };
  if (d < 10) return { text: 'Aproximado', cls: 'meh' };
  return { text: 'Lejano', cls: 'bad' };
}

export const DISCLAIMER = `<div class="notice" role="note"><strong>Receta orientativa.</strong> Es una aproximación calculada a partir del color de muestra de cada tinta.
  El resultado real depende de los pigmentos, la marca, la dilución, la piel y la técnica. Prueba siempre en piel sintética antes de tatuar.</div>`;
