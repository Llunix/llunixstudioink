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
  /** Se descartan colores que ocupan menos que esto del diseño, sin fondo (0..1). Por defecto 0.01. */
  minShare?: number;
  /**
   * Añade los tonos vivos que ocupan poco (verdes, amarillos… de una acuarela)
   * aunque se pase del número de colores pedido. Por defecto true.
   */
  vivid?: boolean;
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

function mean(pts: Lab[]): Lab {
  const m = [0, 0, 0];
  for (const p of pts) { m[0] += p[0]; m[1] += p[1]; m[2] += p[2]; }
  return [m[0] / pts.length, m[1] / pts.length, m[2] / pts.length];
}

function quantile(sorted: number[], q: number): number {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(q * (sorted.length - 1))))];
}

/** Parte mínima del borde que debe ocupar el fondo para considerarlo fondo. */
const BG_MIN_BORDER = 0.4;

/**
 * Modelo del fondo a partir de los píxeles del borde: tono (a, b) dominante con
 * su dispersión y rango de claridad. Devuelve null si ningún tono domina el borde
 * (el diseño llega hasta los bordes o no hay fondo uniforme).
 */
export function backgroundModel(border: Lab[]): { lab: Lab; test: (p: Lab) => boolean } | null {
  if (border.length < 20) return null;
  // Una luz más fuerte o más débil escala a la vez L, a y b (aprox.), así que se
  // compara el tono normalizado por la claridad: a/L, b/L.
  const abDist = (p: Lab, c: number[]) => { const L = Math.max(p[0], 0.05); return Math.hypot(p[1] / L - c[0], p[2] / L - c[1]); };
  // Centro de tono: mediana de a y b, refinada con los píxeles cercanos.
  const med = (xs: number[]) => quantile(xs.slice().sort((x, y) => x - y), 0.5);
  const na = (p: Lab) => p[1] / Math.max(p[0], 0.05), nb = (p: Lab) => p[2] / Math.max(p[0], 0.05);
  let c = [med(border.map(na)), med(border.map(nb))];
  let inl = border;
  for (let it = 0; it < 3; it++) {
    inl = border.filter((p) => abDist(p, c) < 0.05);
    if (inl.length < border.length * BG_MIN_BORDER) return null;
    c = [med(inl.map(na)), med(inl.map(nb))];
  }
  const d = inl.map((p) => abDist(p, c)).sort((x, y) => x - y);
  const tolAB = Math.min(0.03, Math.max(0.022, quantile(d, 0.9) * 1.4));
  const Ls = inl.map((p) => p[0]).sort((x, y) => x - y);
  // Más margen hacia arriba: el centro de una foto suele estar más iluminado que el borde.
  const lo = quantile(Ls, 0.02) - 0.05, hi = quantile(Ls, 0.98) + 0.12;
  return {
    lab: mean(inl),
    test: (p: Lab) => p[0] >= lo && p[0] <= hi && abDist(p, c) < tolAB,
  };
}

/** Croma mínimo (OKLab) para considerar un píxel «con color» y no gris. */
const VIVID_C = 0.05;
/** Ancho de cada sector de tono, en grados. */
const HUE_SECTOR = 30;
/** Parte mínima del diseño que debe ocupar un tono para añadirlo. */
const VIVID_MIN = 0.003;
/** Como mucho, cuántos tonos vivos se añaden. */
const VIVID_MAX = 10;

const chroma = (p: Lab) => Math.hypot(p[1], p[2]);
const hueOf = (p: Lab) => (Math.atan2(p[2], p[1]) * 180) / Math.PI;
const hueDiff = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

type VGroup = { lab: Lab; n: number; vivid?: boolean };
function addVividHues(design: Lab[], groups: VGroup[], mergeBelow: number): VGroup[] {
  const sectors = Math.round(360 / HUE_SECTOR);
  const bins: Lab[][] = Array.from({ length: sectors }, () => []);
  for (const p of design) {
    if (chroma(p) < VIVID_C) continue;
    bins[Math.floor(((hueOf(p) + 360) % 360) / HUE_SECTOR) % sectors].push(p);
  }
  const minN = Math.max(8, design.length * VIVID_MIN);
  // Candidatos: color medio de cada sector con suficientes píxeles, de más a menos.
  // Se usa la mitad más saturada de cada sector: en los bordes y veladuras el
  // tono se mezcla con el gris o el papel, y la media se quedaría apagada.
  const vividMean = (b: Lab[]) => { const cs = b.map(chroma).sort((x, y) => x - y); const q = quantile(cs, 0.5); return mean(b.filter((p) => chroma(p) >= q)); };
  const cands = bins.filter((b) => b.length >= minN).map((b) => ({ lab: vividMean(b), n: b.length })).sort((a, b) => b.n - a.n);
  const out = groups.slice();
  let added = 0;
  // ¿Algún color ya elegido representa este tono? (tono cercano y croma parecido, o casi igual).
  const covered = (c: Lab) => out.some((g) => 100 * Math.sqrt(d2(g.lab, c)) < mergeBelow ||
    (chroma(g.lab) >= chroma(c) * 0.75 && hueDiff(hueOf(g.lab), hueOf(c)) < 20 && Math.abs(g.lab[0] - c[0]) < 0.12));
  for (const c of cands) {
    if (added >= VIVID_MAX) break;
    if (covered(c.lab)) continue;
    out.push({ lab: c.lab, n: 0, vivid: true });
    added++;
  }
  if (!added) return groups;
  // Reparto final: cada píxel al color más cercano; se recalculan medias y partes.
  const acc = out.map(() => [0, 0, 0, 0]);
  for (const p of design) {
    let best = 0, bd = Infinity;
    for (let c = 0; c < out.length; c++) { const d = d2(p, out[c].lab); if (d < bd) { bd = d; best = c; } }
    const a = acc[best]; a[0] += p[0]; a[1] += p[1]; a[2] += p[2]; a[3]++;
  }
  // Los tonos añadidos conservan el color medio de su sector (si no, los píxeles
  // de transición los arrastran hacia el gris); los demás se recalculan.
  return out
    .map((g, c) => ({ ...g, lab: c >= groups.length || !acc[c][3] ? g.lab : [acc[c][0] / acc[c][3], acc[c][1] / acc[c][3], acc[c][2] / acc[c][3]] as Lab, n: acc[c][3] }))
    .filter((g) => g.n > 0);
}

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
  const minShare = options.minShare ?? 0.01;
  const vivid = options.vivid ?? true;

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

  // 2) Fondo (papel, piel sintética, piel): se modela con los píxeles del borde.
  //    Con luz desigual el fondo cambia sobre todo de claridad, poco de tono; así
  //    que se mira su tono (a, b) y un rango de claridad. Los píxeles que encajan
  //    se apartan antes de buscar colores: no se pintan y no cuentan.
  const bgModel = backgroundModel(pts.filter((_, i) => onBorder[i]));
  const design: Lab[] = [];
  const bgPts: Lab[] = [];
  for (const p of pts) (bgModel && bgModel.test(p) ? bgPts : design).push(p);

  // 3) Primero muchos grupos pequeños (k-means), luego se unen los más parecidos
  //    (criterio de Ward) hasta quedarnos con los pedidos. Así un color pequeño
  //    pero distinto (un acento, el contorno) no se pierde dentro de uno grande.
  const rand = rng(12345);
  type Group = { lab: Lab; n: number; vivid?: boolean };
  let groups: Group[] = [];
  if (design.length) {
    const k0 = Math.min(design.length, Math.max(k * 3, 12), 36);
    const centers = kmeansPP(design, k0, rand);
    const assign = lloyd(design, centers);
    groups = centers.map((lab) => ({ lab, n: 0 }));
    for (let i = 0; i < design.length; i++) groups[assign[i]].n++;
    groups = groups.filter((g) => g.n > 0);
  }
  const mergeInto = (a: Group, b: Group) => {
    const n = a.n + b.n;
    a.lab = [0, 1, 2].map((c) => (a.lab[c] * a.n + b.lab[c] * b.n) / n) as Lab;
    a.n = n;
  };

  let bg: Group | null = null;
  if (bgPts.length) {
    bg = { lab: mean(bgPts), n: bgPts.length };
    // Grupos cuyo color medio también es fondo (bordes suaves, grano) se suman a él.
    for (let i = groups.length - 1; i >= 0; i--) if (bgModel!.test(groups[i].lab)) mergeInto(bg, groups.splice(i, 1)[0]);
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

  // 5) Tonos vivos minoritarios. Con pocos colores, la unión por área se come
  //    los tonos pequeños pero saturados (las escamas arcoíris de una acuarela
  //    acaban dentro de los grises). Se reparte el círculo de tonos en sectores y,
  //    si un sector tiene bastantes píxeles con color y ningún color de la paleta
  //    lo representa, se añade su color medio.
  if (vivid && design.length) groups = addVividHues(design, groups, mergeBelow);

  const minVividN = Math.max(8, design.length * VIVID_MIN * 0.5);
  const out = groups.map((g) => ({ ...g, isBackground: false }));
  if (bg) out.push({ ...bg, isBackground: true, vivid: false });
  return out
    .map((g) => ({ hex: oklabToHex(g.lab), lab: g.lab, share: g.n / pts.length, isBackground: g.isBackground, vivid: !!g.vivid }))
    // El mínimo se mide sobre el diseño (sin fondo): en una foto con mucho papel
    // alrededor, un color pequeño del dibujo no debe desaparecer por eso.
    .filter((c) => c.isBackground || c.share * pts.length >= minShare * design.length || (c.vivid && c.share * pts.length >= minVividN))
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

/**
 * Asigna cada píxel de la imagen a uno de `colors` (índice) o -1 si es
 * transparente. El fondo se reconoce con el mismo modelo que `extractPalette`
 * (borde de la imagen), no solo por cercanía: así una zona de piel más
 * iluminada sigue siendo fondo.
 */
export function labelPixels(
  data: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  colors: { lab: Lab; isBackground?: boolean }[],
): Int16Array {
  const out = new Int16Array(width * height).fill(-1);
  if (!colors.length) return out;
  const bgIdx = colors.findIndex((c) => c.isBackground);
  const design = colors.map((c, i) => i).filter((i) => i !== bgIdx);
  // Modelo de fondo con una muestra del borde.
  let model: ReturnType<typeof backgroundModel> = null;
  if (bgIdx >= 0) {
    const border: Lab[] = [];
    const bw = Math.max(1, Math.round(Math.min(width, height) * 0.03));
    const step = Math.max(1, Math.floor(Math.sqrt((width * height) / 40000)));
    for (let y = 0; y < height; y += step) for (let x = 0; x < width; x += step) {
      if (!(x < bw || y < bw || x >= width - bw || y >= height - bw)) continue;
      const i = (y * width + x) * 4;
      if (data[i + 3] >= 128) border.push(linearRgbToOklab([LIN[data[i]], LIN[data[i + 1]], LIN[data[i + 2]]]));
    }
    model = backgroundModel(border);
  }
  const cache = new Map<number, number>();
  for (let p = 0, i = 0; p < width * height; p++, i += 4) {
    if (data[i + 3] < 128) continue;
    const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    let lbl = cache.get(key);
    if (lbl === undefined) {
      const lab = linearRgbToOklab([LIN[data[i]], LIN[data[i + 1]], LIN[data[i + 2]]]);
      if (bgIdx >= 0 && (model ? model.test(lab) : false)) lbl = bgIdx;
      else {
        let best = Infinity;
        lbl = bgIdx >= 0 && !design.length ? bgIdx : design[0];
        for (const j of design) { const d = d2(lab, colors[j].lab); if (d < best) { best = d; lbl = j; } }
        // Sin modelo, el fondo compite como un color más.
        if (bgIdx >= 0 && !model && d2(lab, colors[bgIdx].lab) < best) lbl = bgIdx;
      }
      cache.set(key, lbl);
    }
    out[p] = lbl;
  }
  return out;
}

export interface RegionMark { label: number; x: number; y: number; size: number }

/**
 * Para «pintar por números»: busca las zonas de cada color (por celdas de
 * `cell` píxeles) y devuelve un punto bien dentro de cada zona grande, donde
 * poner su número. `size` es aproximadamente el hueco libre alrededor (px).
 */
export function regionMarks(labels: Int16Array, width: number, height: number, cell = 4, minCells = 30): RegionMark[] {
  const gw = Math.ceil(width / cell), gh = Math.ceil(height / cell);
  // Etiqueta mayoritaria de cada celda.
  const grid = new Int16Array(gw * gh).fill(-1);
  const counts = new Map<number, number>();
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    counts.clear();
    for (let y = gy * cell; y < Math.min(height, (gy + 1) * cell); y++) for (let x = gx * cell; x < Math.min(width, (gx + 1) * cell); x++) {
      const l = labels[y * width + x];
      counts.set(l, (counts.get(l) ?? 0) + 1);
    }
    let best = -1, bn = 0;
    for (const [l, n] of counts) if (n > bn) { bn = n; best = l; }
    grid[gy * gw + gx] = best;
  }
  // Distancia (chamfer) de cada celda al borde de su zona.
  const dist = new Float32Array(gw * gh);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    const i = y * gw + x, l = grid[i];
    const edge = x === 0 || y === 0 || x === gw - 1 || y === gh - 1;
    dist[i] = edge ? 1 : Infinity;
    if (!edge) {
      if (grid[i - 1] !== l || grid[i - gw] !== l) dist[i] = 1;
      else dist[i] = Math.min(dist[i - 1] + 1, dist[i - gw] + 1, dist[i - gw - 1] + 1.4, dist[i - gw + 1] + 1.4);
    }
  }
  for (let y = gh - 1; y >= 0; y--) for (let x = gw - 1; x >= 0; x--) {
    const i = y * gw + x, l = grid[i];
    if (x < gw - 1) dist[i] = grid[i + 1] !== l ? Math.min(dist[i], 1) : Math.min(dist[i], dist[i + 1] + 1);
    if (y < gh - 1) {
      dist[i] = grid[i + gw] !== l ? Math.min(dist[i], 1) : Math.min(dist[i], dist[i + gw] + 1);
      if (x < gw - 1 && grid[i + gw + 1] === l) dist[i] = Math.min(dist[i], dist[i + gw + 1] + 1.4);
      if (x > 0 && grid[i + gw - 1] === l) dist[i] = Math.min(dist[i], dist[i + gw - 1] + 1.4);
    }
  }
  // Zonas conectadas: el punto más interior de cada una.
  const seen = new Uint8Array(gw * gh);
  const marks: RegionMark[] = [];
  for (let s = 0; s < gw * gh; s++) {
    if (seen[s] || grid[s] < 0) continue;
    const l = grid[s];
    let n = 0, bi = s;
    const stack = [s];
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      n++;
      if (dist[i] > dist[bi]) bi = i;
      const x = i % gw, y = (i / gw) | 0;
      const nb = [x > 0 ? i - 1 : -1, x < gw - 1 ? i + 1 : -1, y > 0 ? i - gw : -1, y < gh - 1 ? i + gw : -1];
      for (const j of nb) if (j >= 0 && !seen[j] && grid[j] === l) { seen[j] = 1; stack.push(j); }
    }
    if (n >= minCells && dist[bi] >= 2) {
      marks.push({ label: l, x: ((bi % gw) + 0.5) * cell, y: (((bi / gw) | 0) + 0.5) * cell, size: dist[bi] * cell });
    }
  }
  return marks;
}
