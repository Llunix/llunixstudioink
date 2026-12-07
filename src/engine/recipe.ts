/**
 * Motor de recetas orientativas: dado un color de referencia y las tintas
 * disponibles, busca la combinación (1-4 tintas) cuya mezcla prevista se
 * acerca más en OKLab, y la expresa en porcentajes y gotas.
 */

import { hexToOklab, deltaE, type Lab } from './color.ts';
import { inkModelFromHex, mixOklab, mixHex, type InkModel } from './mixing.ts';
import type { Ink, Recipe, RecipeOptions, RecipeResult, MatchQuality } from './types.ts';

export const DISCLAIMER =
  'Receta orientativa. El resultado real depende de los pigmentos de cada marca, ' +
  'la dilución, la técnica, la piel y la cicatrización. Haz siempre una prueba ' +
  'en piel sintética antes de usar la mezcla.';

export function qualityFor(dE: number): MatchQuality {
  if (dE < 2) return 'muy cercano';
  if (dE < 5) return 'cercano';
  if (dE < 10) return 'aproximado';
  return 'lejano';
}

interface Candidate {
  idx: number[];
  w: number[];
  err: number;
}

function* combinations(n: number, k: number, start = 0, acc: number[] = []): Generator<number[]> {
  if (acc.length === k) {
    yield acc.slice();
    return;
  }
  for (let i = start; i <= n - (k - acc.length); i++) {
    acc.push(i);
    yield* combinations(n, k, i + 1, acc);
    acc.pop();
  }
}

/** Todos los repartos de `steps` unidades entre k tintas, con al menos 1 cada una. */
function* compositions(steps: number, k: number): Generator<number[]> {
  if (k === 1) {
    yield [steps];
    return;
  }
  for (let first = 1; first <= steps - (k - 1); first++) {
    for (const rest of compositions(steps - first, k - 1)) yield [first, ...rest];
  }
}

function evalErr(models: InkModel[], idx: number[], w: number[], target: Lab): number {
  return deltaE(mixOklab(idx.map((i) => models[i]), w), target);
}

/** Búsqueda local: mueve proporción entre pares de tintas con paso decreciente. */
function refine(models: InkModel[], c: Candidate, target: Lab): Candidate {
  let w = c.w.slice();
  let err = c.err;
  const k = w.length;
  if (k === 1) return c;
  for (let step = 0.04; step >= 0.0025; step /= 2) {
    let improved = true;
    while (improved) {
      improved = false;
      for (let i = 0; i < k; i++) {
        for (let j = 0; j < k; j++) {
          if (i === j || w[j] - step < 0.005) continue;
          const t = w.slice();
          t[i] += step;
          t[j] -= step;
          const e = evalErr(models, c.idx, t, target);
          if (e < err - 1e-9) {
            w = t;
            err = e;
            improved = true;
          }
        }
      }
    }
  }
  return { idx: c.idx, w, err };
}

/** Reparte `total` unidades según `weights` (resto mayor), con mínimo 1 por tinta. */
/** Máximo de gotas de una receta (para tonos muy claros). */
const MAX_DROPS = 120;

export function apportion(weights: number[], total: number): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  const raw = weights.map((w) => (w / sum) * total);
  const out = raw.map((r) => Math.max(1, Math.floor(r)));
  let diff = total - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, frac: r - Math.floor(r) })).sort((a, b) => b.frac - a.frac);
  for (let n = 0; diff > 0; n++, diff--) out[order[n % order.length].i]++;
  // Si el mínimo de 1 nos pasó del total, quitamos de las más grandes.
  while (diff < 0) {
    const big = out.indexOf(Math.max(...out));
    out[big]--;
    diff++;
  }
  return out;
}

export function findRecipes(targetHex: string, inks: Ink[], options: RecipeOptions = {}): RecipeResult {
  const maxInks = Math.min(4, Math.max(1, options.maxInks ?? 3));
  const minShare = options.minShare ?? 0.03;
  const alternatives = options.alternatives ?? 3;
  const target = hexToOklab(targetHex);

  if (inks.length === 0) return { targetHex, recipes: [], disclaimer: DISCLAIMER };

  const models = inks.map((ink) => inkModelFromHex(ink.hex, ink.strength ?? 1));
  const n = inks.length;
  const kMax = Math.min(maxInks, n);

  // 1) Rejilla gruesa para cada combinación de tintas.
  const coarse: Candidate[] = [];
  for (let k = 1; k <= kMax; k++) {
    const steps = k <= 2 ? 40 : k === 3 ? 20 : 10;
    // Con muchas tintas, limitamos combinaciones de 4 a las 12 tintas más útiles.
    let pool = [...Array(n).keys()];
    if (k === 4 && n > 12) {
      const best = new Map<number, number>();
      for (const c of coarse) for (const i of c.idx) best.set(i, Math.min(best.get(i) ?? Infinity, c.err));
      pool = pool.sort((a, b) => (best.get(a) ?? Infinity) - (best.get(b) ?? Infinity)).slice(0, 12);
    }
    for (const combo of combinations(pool.length, k)) {
      const idx = combo.map((c) => pool[c]);
      let bestC: Candidate | null = null;
      for (const parts of compositions(steps, k)) {
        const w = parts.map((p) => p / steps);
        const err = evalErr(models, idx, w, target);
        if (!bestC || err < bestC.err) bestC = { idx, w, err };
      }
      if (bestC) coarse.push(bestC);
    }
  }

  // 2) Refinar las mejores combinaciones.
  coarse.sort((a, b) => a.err - b.err);
  const refined = coarse.slice(0, 30).map((c) => refine(models, c, target));

  // 3) Limpiar tintas residuales, penalizar ligeramente recetas con más tintas
  //    (son más difíciles de reproducir) y eliminar duplicados.
  const seen = new Set<string>();
  const ranked: Candidate[] = [];
  for (const c of refined) {
    // Una tinta con muy poca proporción se quita solo si apenas cambia el color:
    // en los pasteles (mucho blanco) 1 gota de color entre 50 sí importa.
    const keep = c.w.map((_, i) => i).filter((i) => {
      if (c.w[i] >= minShare) return true;
      if (c.w[i] < 0.005 || Math.max(...c.w) < 0.85) return false; // solo en diluciones (pasteles)
      const rest = c.w.map((w, j) => (j === i ? 0 : w));
      return evalErr(models, c.idx, rest, target) - c.err > 1;
    });
    const idx = keep.map((i) => c.idx[i]);
    const wRaw = keep.map((i) => c.w[i]);
    const s = wRaw.reduce((a, b) => a + b, 0);
    const w = wRaw.map((x) => x / s);
    const key = idx.slice().sort((a, b) => a - b).join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    ranked.push({ idx, w, err: evalErr(models, idx, w, target) });
  }
  const score = (c: Candidate) => c.err + 0.4 * (c.idx.length - 1);
  ranked.sort((a, b) => score(a) - score(b));

  // Solo mostramos alternativas que no sean mucho peores que la mejor.
  const bestScore = ranked.length ? score(ranked[0]) : 0;
  const shown = ranked.filter((c, i) => i === 0 || score(c) < bestScore + 4);
  const recipes = shown.slice(0, alternatives).map((c) => buildRecipe(c, inks, models, target, options.totalDrops));
  return { targetHex, recipes, disclaimer: DISCLAIMER };
}

function buildRecipe(c: Candidate, inks: Ink[], models: InkModel[], target: Lab, fixedDrops?: number): Recipe {
  const sel = c.idx.map((i) => models[i]);

  // Elegir total de gotas: el menor (10-40) cuyo redondeo apenas empeore el color.
  let totalDrops = fixedDrops ?? 0;
  if (!fixedDrops) {
    // Con una tinta muy minoritaria (pasteles) hace falta una mezcla más grande:
    // hasta 1 gota de color por cada ~100 de blanco.
    const maxT = Math.min(MAX_DROPS, Math.max(40, Math.ceil(1 / Math.min(...c.w))));
    let bestT = maxT;
    let bestE = Infinity;
    for (let t = Math.max(10, c.idx.length); t <= maxT; t++) {
      const e = deltaE(mixOklab(sel, apportion(c.w, t)), target);
      if (e < bestE - 0.05) {
        bestE = e;
        bestT = t;
      }
      if (e - c.err < (t > 40 ? 1 : 0.5)) {
        bestT = t;
        break;
      }
    }
    totalDrops = bestT;
  }
  totalDrops = Math.max(totalDrops, c.idx.length);
  const drops = apportion(c.w, totalDrops);
  const percents = apportion(c.w, 100);

  const order = c.idx.map((_, j) => j).sort((a, b) => c.w[b] - c.w[a]);
  const components = order.map((j) => ({
    inkId: inks[c.idx[j]].id,
    name: inks[c.idx[j]].name,
    percent: percents[j],
    drops: drops[j],
  }));

  const dE = deltaE(mixOklab(sel, drops), target);
  const warnings: string[] = [];
  if (dE >= 10) warnings.push('Con tus tintas no se llega bien a este color: falta un tono más cercano.');
  else if (dE >= 5) warnings.push('El color queda algo lejos; revisa si alguna tinta que no tienes ayudaría.');
  if (components.some((x) => x.percent < 5))
    warnings.push('Lleva una cantidad muy pequeña de alguna tinta: mide con cuidado, pequeños errores cambian mucho el tono.');
  if (components.length >= 4) warnings.push('Cuatro tintas son más difíciles de repetir con exactitud.');

  return {
    components,
    totalDrops,
    predictedHex: mixHex(sel, drops),
    deltaE: Math.round(dE * 10) / 10,
    quality: qualityFor(dE),
    warnings,
  };
}
