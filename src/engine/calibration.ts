/**
 * Calibración con pruebas en piel sintética.
 *
 * Dos niveles:
 * 1. Lo más fiable: probar cada tinta pura en piel sintética y guardar ese
 *    color medido como `hex` de la tinta. Así el motor parte de cómo se ve
 *    realmente sobre ese soporte.
 * 2. Con pruebas de mezclas: ajustar la fuerza tintórea (`strength`) de cada
 *    tinta para que las mezclas previstas se parezcan a las medidas.
 */

import { hexToOklab, deltaE } from './color.ts';
import { inkModelFromHex, mixOklab, mixHex } from './mixing.ts';
import type { Ink, SkinTest } from './types.ts';

export interface CalibrationResult {
  /** Tintas con `strength` ajustada (las no usadas en pruebas no cambian). */
  inks: Ink[];
  /** Error medio (ΔE) de las pruebas antes y después de calibrar. */
  errorBefore: number;
  errorAfter: number;
  /** Por prueba: lo que predecía el motor y lo medido. */
  details: { predictedHex: string; measuredHex: string; deltaE: number }[];
}

function testErrors(inks: Ink[], tests: SkinTest[]) {
  const byId = new Map(inks.map((i) => [i.id, i]));
  return tests.map((t) => {
    const parts = t.parts.filter((p) => byId.has(p.inkId) && p.drops > 0);
    const models = parts.map((p) => {
      const ink = byId.get(p.inkId)!;
      return inkModelFromHex(ink.hex, ink.strength ?? 1);
    });
    const w = parts.map((p) => p.drops);
    return {
      predictedHex: mixHex(models, w),
      measuredHex: t.measuredHex,
      deltaE: deltaE(mixOklab(models, w), hexToOklab(t.measuredHex)),
    };
  });
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/**
 * Ajusta la fuerza tintórea de las tintas usadas en las pruebas (descenso por
 * coordenadas en escala logarítmica, con una pequeña penalización para no
 * alejarse sin motivo de 1). La fuerza queda limitada a 0.2-5.
 */
export function calibrateStrengths(inks: Ink[], tests: SkinTest[]): CalibrationResult {
  const before = testErrors(inks, tests);
  const used = new Set(tests.flatMap((t) => t.parts.map((p) => p.inkId)));
  let current = inks.map((i) => ({ ...i, strength: i.strength ?? 1 }));

  const cost = (list: Ink[]) =>
    mean(testErrors(list, tests).map((d) => d.deltaE)) +
    0.3 * list.reduce((a, i) => a + (used.has(i.id) ? Math.log(i.strength ?? 1) ** 2 : 0), 0);

  let c = cost(current);
  for (let step = 0.4; step > 0.01; step /= 2) {
    let improved = true;
    while (improved) {
      improved = false;
      for (let k = 0; k < current.length; k++) {
        if (!used.has(current[k].id)) continue;
        for (const dir of [1, -1]) {
          const s = Math.min(5, Math.max(0.2, current[k].strength * Math.exp(dir * step)));
          const trial = current.map((ink, j) => (j === k ? { ...ink, strength: s } : ink));
          const tc = cost(trial);
          if (tc < c - 1e-6) {
            current = trial;
            c = tc;
            improved = true;
          }
        }
      }
    }
  }

  current = current.map((i) => ({ ...i, strength: Math.round(i.strength * 100) / 100 }));
  const after = testErrors(current, tests);
  return {
    inks: current,
    errorBefore: Math.round(mean(before.map((d) => d.deltaE)) * 10) / 10,
    errorAfter: Math.round(mean(after.map((d) => d.deltaE)) * 10) / 10,
    details: after.map((d) => ({ ...d, deltaE: Math.round(d.deltaE * 10) / 10 })),
  };
}
