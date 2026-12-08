// Planes de la app: Gratis y Pro.
//
// Mientras dure el «acceso anticipado» (PLAN.earlyAccess = true) todo está desbloqueado para todo el mundo
// y no se cobra nada. Para empezar a cobrar basta con poner earlyAccess: false y activar la compra
// (PLAN.billing.enabled = true) cuando las suscripciones estén creadas en Play Console.
import { getPlayBilling } from './billing.js';

export const PLAN = {
  earlyAccess: true,
  // Texto opcional con la fecha de fin, p. ej. 'hasta el 31 de marzo'. Vacío = sin fecha anunciada.
  earlyAccessUntil: '',
  // Lo que podrá hacer gratis cuando acabe el acceso anticipado.
  freePhotosPerMonth: 5,
  billing: {
    enabled: false,
    // Identificadores de las suscripciones en Play Console (Monetizar > Suscripciones).
    products: { monthly: 'pro_mensual', yearly: 'pro_anual' },
    // Precios orientativos para la pantalla; en Android se muestran los reales de Google Play.
    fallbackPrices: { monthly: '3,99 € / mes', yearly: '29,99 € / año' },
    // Servidor que confirma la compra con Google (obligatorio antes de 3 días o Google la devuelve).
    acknowledgeUrl: '',
  },
};

const KEY = 'plan-state';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
const save = s => localStorage.setItem(KEY, JSON.stringify(s));
const monthKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/** Fecha en que esta persona abrió la app por primera vez (para reconocer a los primeros usuarios). */
export function memberSince() {
  const s = load();
  if (!s.since) { s.since = new Date().toISOString(); save(s); }
  return new Date(s.since);
}

/** ¿Es uno de los primeros usuarios (llegó durante el acceso anticipado)? */
export function isFounder() {
  const s = load();
  if (PLAN.earlyAccess && !s.founder) { s.founder = true; save(s); }
  return !!load().founder;
}

export const hasProSubscription = () => !!load().pro;
export const isPro = () => PLAN.earlyAccess || hasProSubscription();

export function photosThisMonth() {
  const s = load();
  return s.month === monthKey() ? s.photos || 0 : 0;
}

export function photosLeft() {
  if (isPro()) return Infinity;
  return Math.max(0, PLAN.freePhotosPerMonth - photosThisMonth());
}

export const canAnalysePhoto = () => photosLeft() > 0;

export function registerPhotoUse() {
  const s = load();
  if (s.month !== monthKey()) { s.month = monthKey(); s.photos = 0; }
  s.photos = (s.photos || 0) + 1;
  save(s);
}

/** Comprueba en Google Play si hay una suscripción Pro activa (solo dentro de la app de Android). */
export async function refreshSubscription() {
  if (!PLAN.billing.enabled) return hasProSubscription();
  const play = await getPlayBilling();
  if (!play) return hasProSubscription();
  const ids = Object.values(PLAN.billing.products);
  const owned = (await play.listPurchases()).filter(p => ids.includes(p.itemId));
  const s = load(); s.pro = owned.length > 0; save(s);
  return s.pro;
}

/** Inicia la compra de un plan ('monthly' | 'yearly'). Devuelve true si queda activa. */
export async function buyPro(which) {
  const play = await getPlayBilling();
  if (!play) throw new Error('La compra solo está disponible en la app de Google Play.');
  await play.buy(PLAN.billing.products[which], PLAN.billing.acknowledgeUrl);
  const s = load(); s.pro = true; save(s);
  return true;
}

/** Precios para mostrar: los reales de Google Play si se pueden leer, si no los orientativos. */
export async function prices() {
  const out = { ...PLAN.billing.fallbackPrices };
  if (!PLAN.billing.enabled) return out;
  const play = await getPlayBilling();
  if (!play) return out;
  try {
    const details = await play.getDetails(Object.values(PLAN.billing.products));
    for (const [k, id] of Object.entries(PLAN.billing.products)) {
      const d = details.find(x => x.itemId === id);
      if (d?.price) out[k] = new Intl.NumberFormat('es-ES', { style: 'currency', currency: d.price.currency }).format(d.price.value)
        + (k === 'monthly' ? ' / mes' : ' / año');
    }
  } catch { /* se quedan los orientativos */ }
  return out;
}
