# Motor de recetas orientativas

Módulo TypeScript puro (sin dependencias ni framework) que, dado un color de
referencia y las tintas del usuario, propone mezclas en **porcentajes y gotas**.

> **Aviso:** las recetas son orientativas. El resultado real depende de los
> pigmentos de cada marca, la dilución, la técnica, la piel y la cicatrización.
> La interfaz debe mostrar siempre `result.disclaimer`.

## Uso

```ts
import { findRecipes, calibrateStrengths } from './src/engine/index.ts';

const inks = [
  { id: 'blanco', name: 'Blanco', hex: '#f4f2ee' },
  { id: 'rojo', name: 'Rojo', hex: '#c4161c' },
  { id: 'amarillo', name: 'Amarillo', hex: '#f6c800' },
];

const res = findRecipes('#ff8800', inks, { maxInks: 3 });
// res.recipes[0] → { components: [{ name: 'Amarillo', percent: 94, drops: 12 }, …],
//                    totalDrops, predictedHex, deltaE, quality, warnings }
```

Opciones: `maxInks` (1-4, por defecto 3), `totalDrops` (si no, elige el menor
entre 10 y 40 que conserve bien la proporción), `minShare` (proporción mínima,
0.03) y `alternatives` (3).

## Cómo funciona

1. **Color → OKLab.** La comparación entre colores se hace en OKLab, un espacio
   perceptual: la distancia (ΔE, escalada ×100) se parece a lo que ve el ojo.
   Calidad: < 2 *muy cercano*, < 5 *cercano*, < 10 *aproximado*, resto *lejano*.
2. **Mezcla sustractiva.** Mezclar tintas no es mezclar luces. Se usa un modelo
   Kubelka-Munk simplificado: cada tinta tiene una relación absorción/dispersión
   (K/S) por canal, deducida de su color; los K/S se suman según la proporción y
   la fuerza tintórea, y se vuelve a color. Por eso amarillo + azul da verde.
3. **Búsqueda.** Prueba combinaciones de 1 a 4 tintas en una rejilla y refina
   las mejores. Penaliza un poco las recetas con más tintas (cuestan más de
   repetir) y devuelve alternativas distintas.
4. **Gotas.** Reparte el total por el método del resto mayor, con al menos una
   gota por tinta, y calcula el color previsto con esas gotas exactas.

## Calibración con piel sintética

- **Lo más útil:** probar cada tinta pura sobre piel sintética y guardar ese
  color medido como `hex` de la tinta.
- **Con pruebas de mezclas:** `calibrateStrengths(inks, tests)` ajusta la
  `strength` de cada tinta usada para que lo previsto se parezca a lo medido, y
  devuelve el error medio antes y después. La fuerza es relativa entre tintas.

## Límites conocidos

- Un color RGB no describe el espectro real de un pigmento; dos tintas que se
  ven iguales pueden mezclar distinto.
- No modela la piel del cliente, la profundidad ni la cicatrización.
- Medir el color con una foto depende de la luz y la cámara: usar luz neutra y
  siempre el mismo método.

## Pruebas

```sh
node --test src/engine/tests/*.test.ts   # Node 22.18+ (ejecuta TypeScript directamente)
node src/engine/demo.ts '#e08a3c'        # ejemplo por consola
```

## Paleta desde una imagen (`palette.ts`)

`extractPalette(rgba, ancho, alto, { colors })` saca los colores principales de
una foto o diseño. Primero modela el **fondo** (papel, piel sintética) con los
píxeles del borde: tono dominante normalizado por la claridad (a/L, b/L, para
aguantar luz desigual) y rango de claridad, con más margen hacia arriba. Los
píxeles que encajan se apartan (`isBackground`) y no cuentan. Con el resto:
k-means en OKLab con muchos grupos (semilla fija), unión jerárquica de Ward
hasta `colors` y unión de grupos casi iguales (ΔE < 4). Como Ward premia el
área, después se recorre el círculo de tonos en sectores de 30°: si un sector
tiene píxeles con color (croma ≥ 0,05, al menos 0,3 % del diseño) y ningún color
elegido lo representa, se añade la media de su mitad más saturada (`vivid`, hasta
10 extra). El mínimo `minShare` se mide sobre el diseño, sin fondo. `sampleAt` promedia un círculo para «tocar» la
foto. La pantalla «Desde foto» (`src/photo.js`) pide una receta a `findRecipes`
para cada color.

Límites: degradados y sombreados se reparten en varios colores cercanos; una
foto de un tatuaje ya hecho incluye la piel, la luz y la cicatrización, así que
es mejor partir del diseño original.
