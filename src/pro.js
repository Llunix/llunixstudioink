// Pantalla «Pro»: qué incluye cada plan y aviso de acceso anticipado.
import { PLAN, isFounder, hasProSubscription, photosThisMonth, prices, buyPro, refreshSubscription } from './plan.js';
import { getPlayBilling } from './billing.js';
import { toast } from './ui.js';

const FREE = [
  ['📷', `${PLAN.freePhotosPerMonth} fotos al mes`],
  ['🧪', 'Crear mezcla sin límite'],
  ['🎨', 'Caps con %, gotas y mapa de colores'],
];
const PRO = [
  ['♾️', 'Fotos ilimitadas', ''],
  ['💾', 'Guardar tus diseños', 'Pronto'],
  ['🎯', 'Calibrar con tus pruebas en piel sintética', 'Pronto'],
  ['📄', 'Exportar la hoja de mezclas en PDF', 'Pronto'],
];

const li = ([icon, text, tag]) => `<li><span class="pf-icon" aria-hidden="true">${icon}</span><span>${text}</span>${tag ? `<span class="pf-tag">${tag}</span>` : ''}</li>`;

export async function renderPro(view) {
  const founder = isFounder();
  const until = PLAN.earlyAccessUntil ? ` ${PLAN.earlyAccessUntil}` : '';
  const used = photosThisMonth();
  const canBuy = !PLAN.earlyAccess && PLAN.billing.enabled && !!(await getPlayBilling());
  const p = await prices();

  view.innerHTML = `
  ${PLAN.earlyAccess ? `
  <section class="ea-hero">
    <div class="ea-badge">✨ Acceso anticipado</div>
    <h2>Ahora mismo, todo es gratis</h2>
    <p>Estamos en una fase gratuita por tiempo limitado${until}. Tienes todas las funciones Pro sin pagar nada y sin registrarte.</p>
    ${founder ? `<div class="founder"><span aria-hidden="true">🏅</span><div><strong>Eres de los primeros</strong><br>
      <span class="small">Cuando empiece Pro, los usuarios del acceso anticipado tendréis un precio especial.</span></div></div>` : ''}
    <a class="btn ea-ask" href="mailto:llunixvr@gmail.com?subject=Opini%C3%B3n%20sobre%20Llunix%20Studio%20Ink">💬 Cuéntanos qué mejorarías</a>
    <p class="small">Tu opinión decide qué llega primero.</p>
  </section>` : hasProSubscription() ? `
  <section class="ea-hero"><div class="ea-badge">⭐ Pro activo</div><h2>Gracias por apoyar Studio Ink</h2></section>` : ''}

  <div class="plans">
    <section class="plan card">
      <h3>Gratis</h3>
      <p class="plan-price">0 €</p>
      <ul class="plan-feats">${FREE.map(li).join('')}</ul>
      ${!PLAN.earlyAccess ? `<p class="muted small">Este mes: ${used} de ${PLAN.freePhotosPerMonth} fotos.</p>` : ''}
    </section>
    <section class="plan card pro">
      <h3>Pro ${PLAN.earlyAccess ? '<span class="pf-tag on">Gratis ahora</span>' : ''}</h3>
      <p class="plan-price">${PLAN.earlyAccess ? `<s>${p.monthly}</s> 0 €` : p.monthly}</p>
      ${!PLAN.earlyAccess ? `<p class="muted small">o ${p.yearly}</p>` : ''}
      <ul class="plan-feats">${PRO.map(li).join('')}</ul>
      ${canBuy && !hasProSubscription() ? `<div class="list">
        <button class="btn primary block" data-buy="monthly">Hazte Pro · ${p.monthly}</button>
        <button class="btn block" data-buy="yearly">Anual · ${p.yearly}</button>
        <p class="muted small">Se renueva sola. Cancela cuando quieras en Google Play &gt; Suscripciones.</p></div>` : ''}
      ${PLAN.earlyAccess ? '<p class="muted small">Ya lo tienes desbloqueado. No hace falta hacer nada.</p>' : ''}
    </section>
  </div>
  <p class="muted small center"><a href="privacidad.html">Privacidad</a> · Las fotos no salen de tu dispositivo.</p>`;

  view.querySelectorAll('[data-buy]').forEach(b => b.addEventListener('click', async () => {
    b.disabled = true;
    try { await buyPro(b.dataset.buy); toast('¡Pro activado!'); renderPro(view); }
    catch (e) { if (e?.name !== 'AbortError') toast(e.message || 'No se ha completado la compra'); }
    finally { b.disabled = false; }
  }));
}

// Al abrir la app, se mira en Google Play si la suscripción sigue activa.
refreshSubscription().catch(() => {});
