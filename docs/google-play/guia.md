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
6. Pasar a producción (ver sección 3b: la cuenta de Jose es personal y de 2026, así que la prueba cerrada es obligatoria).

## 3b. Prueba cerrada obligatoria: 12 testers × 14 días

Cuentas personales creadas después del 13-11-2023: antes de producción hay que hacer una **prueba cerrada con al menos
12 testers apuntados sin interrupción durante 14 días seguidos**. Si alguien se da de baja y vuelve, sus 14 días empiezan de cero.
Se aplica a cada app nueva, aunque ya tengas otra en producción.

1. Play Console > Probar y publicar > Pruebas > **Prueba cerrada** > Crear canal (o usar «Alpha»).
2. Testers: crear una lista de correo con **15 o más cuentas de Gmail** (margen por si alguien falla): compañeros tatuadores,
   clientes de confianza, amigos y familia. Deben usar en el móvil Android la misma cuenta de Google.
3. Subir el `.aab` a ese canal, rellenar países (España como mínimo) y enviar a revisión.
4. Cuando esté aprobado, copiar el **enlace de suscripción** (opt-in) y mandarlo a los testers: abren el enlace, pulsan
   «Convertirme en tester» y después instalan desde Play.
5. Durante los 14 días, que la usen de verdad (subir fotos, crear mezclas). Google mira si hubo uso y si hubo feedback.
   La pantalla ⭐ Pro tiene el enlace «Cuéntanos qué mejorarías» que abre un correo; guarda las respuestas.
6. Pasados los 14 días: Panel > **Solicitar acceso a producción**. Preguntas (en inglés o español):
   - Sobre la prueba: cómo reclutaste testers, cuánto la usaron, qué feedback recibiste y cómo.
   - Sobre la app: público (tatuadores profesionales), qué aporta, instalaciones esperadas el primer año.
   - Preparación: qué cambiaste gracias al feedback y por qué crees que está lista.
   Apunta cada cambio que hagamos por comentarios de testers: sirve para esta respuesta.
7. La revisión suele tardar 7 días o menos. Si hay menos de 12 testers activos, Google pide seguir probando.

Calendario realista: semana 1 crear app y prueba cerrada, semanas 2-3 los 14 días, semana 4 revisión → producción.

## 4. Cuando acabe el acceso anticipado (activar Pro)

1. Play Console > Monetizar > Suscripciones: crear `pro_mensual` y `pro_anual` (con precio especial/oferta para los primeros si se quiere).
2. Volver a generar el paquete con **Play Billing** activado (en Bubblewrap: `"features": {"playBilling": {"enabled": true}}`) y subir la nueva versión.
3. Montar un pequeño servidor que confirme (acknowledge) las compras con la Google Play Developer API y poner su URL en `PLAN.billing.acknowledgeUrl`.
   Google reembolsa las compras no confirmadas a los 3 días.
4. En `src/plan.js`: `earlyAccess: false`, `billing.enabled: true`. Actualizar la política de privacidad y la sección de Seguridad de los datos.
5. En la web (fuera de Android) Google Play no está disponible: ahí el cobro sería con Stripe (pendiente).
