# Publicar Llunix Studio Ink en Google Play

La app se publica como **Trusted Web Activity (TWA)**: una app de Android que abre la PWA a pantalla completa.
Cada cambio que se fusiona en `main` llega a la app sin subir versión nueva a Play (solo hay que subir una nueva
`.aab` si cambian el icono, el nombre o el cobro).

## Fase actual: acceso anticipado gratis

- `src/plan.js` → `PLAN.earlyAccess = true`: todo desbloqueado, etiqueta «✨ Gratis ahora», banner en la portada y pantalla ⭐ Pro.
- Cada persona que abre la app durante esta fase queda marcada como «de los primeros» (en su dispositivo).
- Para anunciar fecha de fin: `PLAN.earlyAccessUntil = 'hasta el 31 de marzo'`.

## 1. URL fija y verificación del dominio (assetlinks)

La app vive en `https://llunix.github.io/llunixstudioink/`. Android comprueba que la app y la web son del mismo dueño
leyendo `https://llunix.github.io/.well-known/assetlinks.json`, **en la raíz del dominio**, no dentro de `/llunixstudioink/`.
Por eso hace falta un repositorio `Llunix/Llunix.github.io` (sitio de usuario de GitHub Pages) que solo contenga ese archivo.
Sin él, la app se abre con una barra de navegador arriba.

## 2. Generar el paquete con PWABuilder (sin instalar nada)

1. Entra en https://www.pwabuilder.com, pega `https://llunix.github.io/llunixstudioink/` y pulsa *Package for stores* → *Android*.
2. Opciones: Package ID `com.llunix.studioink`, nombre `Llunix Studio Ink`, *Signing key*: «Create new».
3. Descarga el zip. Dentro hay: `.aab` (lo que se sube a Play), `signing.keystore` + `signing-key-info.txt`
   (**guárdalos en un sitio seguro, sin ellos no se pueden publicar actualizaciones**) y `assetlinks.json`.

## 3. Play Console

1. *Crear app* → nombre, español, App, Gratis.
2. Rellenar la ficha y los formularios con `ficha.md`.
3. *Integridad de la app*: dejar activada **Firma de apps de Google Play** (recomendado).
4. Subir el `.aab` a **Prueba interna** primero (llega en minutos).
5. Copiar la huella **SHA-256 de la clave de firma de apps** (Configuración > Integridad de la app) y añadirla al `assetlinks.json`
   junto a la de PWABuilder. Ese archivo va al repositorio `Llunix.github.io` en `.well-known/assetlinks.json`.
6. Cuentas personales creadas después del 13-11-2023: Google exige **prueba cerrada con 12 testers durante 14 días** antes de producción.

## 4. Cuando acabe el acceso anticipado (activar Pro)

1. Play Console > Monetizar > Suscripciones: crear `pro_mensual` y `pro_anual` (con precio especial/oferta para los primeros si se quiere).
2. Volver a generar el paquete con **Play Billing** activado (en Bubblewrap: `"features": {"playBilling": {"enabled": true}}`) y subir la nueva versión.
3. Montar un pequeño servidor que confirme (acknowledge) las compras con la Google Play Developer API y poner su URL en `PLAN.billing.acknowledgeUrl`.
   Google reembolsa las compras no confirmadas a los 3 días.
4. En `src/plan.js`: `earlyAccess: false`, `billing.enabled: true`. Actualizar la política de privacidad y la sección de Seguridad de los datos.
5. En la web (fuera de Android) Google Play no está disponible: ahí el cobro sería con Stripe (pendiente).
