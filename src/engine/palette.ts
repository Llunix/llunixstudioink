/**
 * Extracción de la paleta de una imagen: agrupa los píxeles en OKLab con
 * k-means (inicio k-means++ con semilla fija, para que la misma foto dé siempre
 * la misma paleta), une grupos casi iguales y marca el color de fondo.
 *
 * Trabaja sobre un array RGBA (como el de `ImageData.data`), así que no depende
 * del navegador y se puede probar en Node.
 */

import { srgbToLinear, linearRgbToOklab, linearToSrgb, rgbToHex, deltaE, type Lab, type RGB } from './color.ts';

export interface PaletteColor {
  hex: string;
  /** Color medio del grupo en OKLab. */
  lab: Lab;
  /** Proporción de la imagen (sin contar transparentes), 0..1. */
  share: number;
  /** true si parece el fondo (domina el borde de la imagen). */
  isBackground: boolean;
}

export interface PaletteOptions {
  /** Número de colores buscados (2-16), sin contar el fondo. Por defecto 6. */
  colors?: number;
  /** Máximo de píxeles analizados (se toma una muestra regular). Por defecto 40 000. */
  maxSamples?: number;
  /** Grupos más cercanos que esto (ΔE OKLab ×100) se unen. Por defecto 4. */
  mergeBelow?: number;
  /** Se descartan colores que ocupan menos que esto (0..1). Por defecto 0.005. */
  minShare?: number;
}

/** Generador pseudoaleatorio determinista (mulberry32). */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** De OKLab a sRGB lineal (inversa de linearRgbToOklab). */
export function oklabToLinearRgb([L, a, b]: Lab): RGB {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

export function oklabToHex(lab: Lab): string {
  return rgbToHex(oklabToLinearRgb(lab).map((v) => linearToSrgb(v)) as RGB);
}

// Tabla sRGB 8 bits → lineal, para no repetir la potencia por cada píxel.
const LIN = new Float64Array(256);
for (let i = 0; i < 256; i++) LIN[i] = srgbToLinear(i / 255);

function d2(a: Lab, b: Lab): number {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
}

function kmeansPP(pts: Lab[], k: number, rand: () => number): Lab[] {
  const centers: Lab[] = [pts[Math.floor(rand() * pts.length)].slice() as Lab];
  const dist = pts.map((p) => d2(p, centers[0]));
  while (centers.length < k) {
    const sum = dist.reduce((a, b) => a + b, 0);
    if (sum === 0) break; // ya no quedan colores distintos
    let r = rand() * sum;
    let pick = 0;
    while (pick < pts.length - 1 && (r -= dist[pick]) > 0) pick++;
    const c = pts[pick].slice() as Lab;
    centers.push(c);
    for (let i = 0; i < pts.length; i++) dist[i] = Math.min(dist[i], d2(pts[i], c));
  }
  return centers;
}

/** Iteraciones de Lloyd; actualiza `centers` y devuelve el grupo de cada punto. */
function lloyd(pts: Lab[], centers: Lab[], maxIter = 25): Int32Array {
  const assign = new Int32Array(pts.length).fill(-1);
  for (let iter = 0; iter < maxIter; iter++) {
    let changed = 0;
    for (let i = 0; i < pts.length; i++) {
      let best = 0;
      let bd = Infinity;
      for (let c = 0; c < centers.length; c++) {
        const d = d2(pts[i], centers[c]);
        if (d < bd) { bd = d; best = c; }
      }
      if (assign[i] !== best) { changed++; assign[i] = best; }
    }
    if (!changed) break;
    const acc = centers.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < pts.length; i++) {
      const a = acc[assign[i]];
      a[0] += pts[i][0]; a[1] += pts[i][1]; a[2] += pts[i][2]; a[3]++;
    }
    acc.forEach((a, c) => { if (a[3]) centers[c] = [a[0] / a[3], a[1] / a[3], a[2] / a[3]]; });
  }
  return assign;
}

/**
 * @param data   píxeles RGBA (4 bytes por píxel)
 * @param width  ancho en píxeles (para reconocer el borde)
 * @param height alto en píxeles
 */
export function extractPalette(
  data: Uint8ClampedArray | Uint8Array | number[],
  width: number,
  height: number,
  options: PaletteOptions = {},
): PaletteColor[] {
  const k = Math.min(16, Math.max(2, Math.round(options.colors ?? 6)));
  const maxSamples = options.maxSamples ?? 40000;
  const mergeBelow = options.mergeBelow ?? 4;
  const minShare = options.minShare ?? 0.005;

  // 1) Muestra regular de píxeles opacos, recordando cuáles están en el borde.
  const total = width * height;
  const step = Math.max(1, Math.floor(Math.sqrt(total / maxSamples)));
  const pts: Lab[] = [];
  const onBorder: boolean[] = [];
  const border = Math.max(1, Math.round(Math.min(width, height) * 0.03));
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * 4;
      if (data[i + 3] < 128) continue; // transparente
      pts.push(linearRgbToOklab([LIN[data[i]], LIN[data[i + 1]], LIN[data[i + 2]]]));
      onBorder.push(x < border || y < border || x >= width - border || y >= height - border);
    }
  }
  if (!pts.length) return [];

  // 2) Primero muchos grupos pequeños (k-means), luego se unen los más parecidos
  //    (criterio de Ward) hasta quedarnos con los pedidos. Así un color pequeño
  //    pero distinto (un acento, el contorno) no se pierde dentro de uno grande.
  const rand = rng(12345);
  const k0 = Math.min(pts.length, Math.max(k * 3, 12), 36);
  const centers = kmeansPP(pts, k0, rand);
  const assign = lloyd(pts, centers);

  let groups = centers.map((lab) => ({ lab, n: 0, border: 0 }));
  for (let i = 0; i < pts.length; i++) {
    groups[assign[i]].n++;
    if (onBorder[i]) groups[assign[i]].border++;
  }
  groups = groups.filter((g) => g.n > 0);

  // 3) Fondo: si un grupo ocupa más del 60 % del borde, se aparta y no cuenta
  //    entre los colores pedidos.
  const borderTotal = onBorder.filter(Boolean).length;
  let bg: (typeof groups)[number] | null = null;
  if (borderTotal) {
    const top = groups.reduce((bi, g, i) => (g.border > groups[bi].border ? i : bi), 0);
    if (groups[top].border / borderTotal > 0.6) bg = groups.splice(top, 1)[0];
  }

  const mergeInto = (a: (typeof groups)[number], b: (typeof groups)[number]) => {
    const n = a.n + b.n;
    a.lab = [0, 1, 2].map((c) => (a.lab[c] * a.n + b.lab[c] * b.n) / n) as Lab;
    a.n = n;
    a.border += b.border;
  };
  // Grupos casi iguales al fondo (sombras del papel, bordes) se suman al fondo.
  if (bg) {
    for (let i = groups.length - 1; i >= 0; i--) {
      if (deltaE(groups[i].lab, bg.lab) < mergeBelow * 2) mergeInto(bg, groups.splice(i, 1)[0]);
    }
  }

  // 4) Unión jerárquica: siempre el par cuyo coste de Ward es menor. Se sigue
  //    mientras sobren grupos o haya dos casi iguales.
  for (;;) {
    let bi = -1, bj = -1, best = Infinity, bestD = Infinity;
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        const d = d2(groups[i].lab, groups[j].lab);
        const cost = ((groups[i].n * groups[j].n) / (groups[i].n + groups[j].n)) * d;
        if (cost < best) { best = cost; bi = i; bj = j; bestD = d; }
      }
    }
    if (bi < 0) break;
    if (groups.length <= k && 100 * Math.sqrt(bestD) >= mergeBelow) break;
    mergeInto(groups[bi], groups[bj]);
    groups.splice(bj, 1);
  }

  const out = groups.map((g) => ({ ...g, isBackground: false }));
  if (bg) out.push({ ...bg, isBackground: true });
  return out
    .map((g) => ({ hex: oklabToHex(g.lab), lab: g.lab, share: g.n / pts.length, isBackground: g.isBackground }))
    .filter((c) => c.share >= minShare || c.isBackground)
    .sort((a, b) => b.share - a.share);
}

/** Color medio de un círculo de radio `r` alrededor de (x, y). Útil para «tocar» la foto. */
export function sampleAt(data: Uint8ClampedArray | Uint8Array, width: number, height: number, x: number, y: number, r = 3): string {
  let s0 = 0, s1 = 0, s2 = 0, n = 0;
  for (let yy = Math.max(0, y - r); yy <= Math.min(height - 1, y + r); yy++) {
    for (let xx = Math.max(0, x - r); xx <= Math.min(width - 1, x + r); xx++) {
      if ((xx - x) ** 2 + (yy - y) ** 2 > r * r) continue;
      const i = (yy * width + xx) * 4;
      if (data[i + 3] < 128) continue;
      s0 += LIN[data[i]]; s1 += LIN[data[i + 1]]; s2 += LIN[data[i + 2]]; n++;
    }
  }
  if (!n) return '#000000';
  // Promedio en lineal (más fiel a cómo se mezcla la luz que promediar sRGB).
  return rgbToHex([linearToSrgb(s0 / n), linearToSrgb(s1 / n), linearToSrgb(s2 / n)]);
}
