# Llunix Studio Ink

Prototipo de aplicación web instalable (PWA) en español para tatuadores. Todo parte de una imagen: subes una foto o un diseño
y la app te dice **qué tintas usar** para cada color, en qué **proporción** (% y gotas) y **cuántos caps** preparar.

> ⚠️ **Las recetas y cantidades son aproximadas.** Se calculan a partir del color de muestra de cada tinta. El resultado real depende de los
> pigmentos, la marca, la dilución, la piel y la técnica. Prueba siempre en piel sintética antes de tatuar.

## Pantallas

- **Desde foto** (inicio): sube una foto o diseño. La app saca sus colores principales (número ajustable, ignora el fondo) y añade los tonos vivos que ocupan poco, para que no se pierdan entre los grandes
  y dibuja **un cap por color** con el relleno dividido por tintas, el % y las gotas de cada una y el color que debería salir.
  Con «Ajustar» se abre esa mezcla en «Crear mezcla». «📍 Dónde va» enseña la foto con solo las zonas de ese cap a color,
  y «Mapa de colores» pinta la imagen con colores planos; tocando un cap de la lista se resaltan sus zonas.
- **Crear mezcla**: un deslizador por tinta, en gotas o en %; el cap se llena y el color resultante se ve al momento.
  Si vienes de un cap de la foto, compara con el color de la foto (ΔE).

Las tintas son una **paleta base fija** de colores genéricos (blanco, negro, rojo, amarillo, naranja, azul, verde, marrón),
definida en `src/inks.js`. No es de ninguna marca. Los ajustes se guardan en el navegador (localStorage).

### Cantidades (suposiciones ajustables)

Ancho del tatuaje en cm (el alto sale de la proporción de la imagen) × lo que ocupa cada color → área. Consumo de partida:
5 gotas por cada 10 cm² más un 30 % de margen (se cambia en «Ajustes del cálculo»). Caps: pequeño ≈ 8 gotas, mediano ≈ 15,
grande ≈ 25 (1 gota ≈ 0,05 ml). Si la mezcla lleva varias tintas, se prepara un mínimo de gotas para respetar la proporción.

## Planes y Google Play

- `src/plan.js`: planes Gratis / Pro. Ahora mismo **acceso anticipado** (`earlyAccess: true`): todo gratis y desbloqueado, con aviso visual.
- `src/billing.js`: cobro con Google Play Billing (Digital Goods API) para cuando se active Pro.
- `public/privacidad.html`: política de privacidad.
- `docs/google-play/`: guía de publicación y textos de la ficha.

## Desarrollo

```bash
npm install
npm run dev      # servidor local (también accesible desde la red local)
npm test         # pruebas del cálculo de color
npm run build    # genera dist/
```

Estructura:

```
index.html            página única
src/app.js            navegación entre las dos secciones
src/photo.js          «Desde foto»: paleta de la imagen, caps y cantidades
src/mixer.js          «Crear mezcla»: deslizadores y color resultante en vivo
src/inks.js           paleta base de tintas
src/ui.js             utilidades de interfaz y aviso de receta orientativa
src/engine/           motor: OKLab, mezcla Kubelka-Munk, recetas y paleta de imagen (ver su README)
src/styles.css        estilos (tema oscuro, zonas táctiles de 48 px como mínimo)
public/               manifest, service worker e iconos
```

Para instalarla en el iPad o Android hace falta servirla por HTTPS. El flujo `.github/workflows/pages.yml` la publica en
GitHub Pages al subir a `main` (hay que activar Pages con origen «GitHub Actions» en los ajustes del repositorio).

## Suposiciones del prototipo

- **Modelo de mezcla**: Kubelka-Munk simplificado por canal RGB a partir del color de cada tinta (ver `src/engine/README.md`).
- **Tintas**: paleta base fija de colores genéricos, no de ninguna marca.
- **Cantidades**: ver «Cantidades» arriba.
- Las fotos solo se analizan en el dispositivo; no se guardan ni se envían.
