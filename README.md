# Llunix Studio Ink

Prototipo de aplicación web instalable (PWA) en español para tatuadores: guarda tus tintas, elige un color de referencia,
obtén una **receta orientativa** en porcentajes y gotas, y calibra tus mezclas con pruebas en piel sintética.

> ⚠️ **Las recetas son aproximadas.** Se calculan a partir del color de muestra de cada tinta. El resultado real depende de los
> pigmentos, la marca, la dilución, la piel y la técnica. Prueba siempre en piel sintética antes de tatuar.

## Pantallas

- **Mis tintas**: añade, edita y borra tintas (nombre, marca, color de muestra, notas). El color se puede tomar de una foto.
  Si empiezas de cero, puedes cargar 8 tintas genéricas de ejemplo.
- **Nueva receta**: elige el color objetivo (selector, código o foto), el máximo de tintas (1–3), las gotas totales y qué tintas usar.
  La app propone hasta 3 opciones con el color estimado, la diferencia ΔE y el reparto en % y gotas.
- **Mis mezclas**: guarda recetas, ajusta las gotas totales, registra pruebas en piel sintética (color obtenido, estado, técnica, notas)
  y pide una **receta corregida** que compense la desviación de la última prueba. Las correcciones se guardan como nuevas versiones.
- **Copia de seguridad** (menú ⋯): exporta e importa todos los datos en un archivo `.json`.

## Datos

Todo se guarda en el propio dispositivo (IndexedDB). No hay cuentas ni servidor. Safari en iPad/iPhone puede borrar los datos de webs
que no se usan durante semanas (sobre todo si la app no está en la pantalla de inicio), por eso conviene exportar copias.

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
src/app.js            pantallas, navegación y acciones
src/db.js             IndexedDB + exportar/importar
src/color.js          conversión de color, ΔE (CIEDE2000) y motor de recetas provisional
src/styles.css        estilos (tema oscuro, botones de 48 px como mínimo)
public/               manifest, service worker e iconos
```

Para instalarla en el iPad o Android hace falta servirla por HTTPS. El flujo `.github/workflows/pages.yml` la publica en
GitHub Pages al subir a `main` (hay que activar Pages con origen «GitHub Actions» en los ajustes del repositorio).

## Suposiciones del prototipo

- **Modelo de mezcla**: Kubelka-Munk simplificado de una constante, por canal RGB, a partir del color de muestra de cada tinta,
  con un suelo de reflectancia del 3 % para que una tinta muy saturada no domine con un 1 %. Es un modelo provisional:
  se sustituirá por el motor de recetas que se está desarrollando aparte (`src/engine/`).
- Cada tinta de una mezcla lleva al menos un 2 %, y en gotas al menos 1.
- Se prefieren mezclas con menos tintas si la tinta extra mejora menos de 1 ΔE.
- **Calibración**: la diferencia entre el color estimado y el de la última prueba se trata como un sesgo constante y se busca una receta
  para «objetivo − sesgo». Es una corrección simple, no aprende la fuerza de cada tinta.
- Las fotos solo se usan para tomar el color; no se guardan.
- Las tintas de ejemplo son colores genéricos, no de ninguna marca.
