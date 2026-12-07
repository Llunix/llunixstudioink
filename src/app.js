import './styles.css';
import { renderPhoto } from './photo.js';
import { renderMixer } from './mixer.js';

const view = document.getElementById('view');

// ---------- rutas ----------
// Dos secciones: «Desde foto» (inicio) y «Crear mezcla».
async function route() {
  const [, section = 'foto'] = (location.hash || '#/foto').split('/');
  document.querySelectorAll('.tabbar a').forEach(a => { if (a.dataset.tab === section) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (section === 'mezcla') renderMixer(view);
  else await renderPhoto(view);
}
window.addEventListener('hashchange', () => { route(); window.scrollTo(0, 0); });
route();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(err => console.warn('SW', err)));
}
