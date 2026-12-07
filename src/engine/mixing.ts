/**
 * Modelo de mezcla sustractiva aproximado (Kubelka-Munk de una constante,
 * aplicado por canal RGB lineal).
 *
 * Cada tinta se describe por su color "masivo" (cómo se ve sobre blanco,
 * capa opaca). De ese color se deduce su relación absorción/dispersión K/S
 * en cada canal. Al mezclar, los K/S se suman ponderados por la proporción
 * (y por la fuerza tintórea de cada tinta), y se vuelve a reflectancia.
 *
 * Es una simplificación: los pigmentos reales tienen espectros completos,
 * distinta opacidad y tamaño de partícula, y la piel cambia el resultado.
 */

import { type RGB, hexToRgb, srgbToLinear, linearToSrgb, linearRgbToOklab, type Lab, rgbToHex } from './color.ts';

/**
 * Los pigmentos reales nunca reflejan 0 % ni 100 % en un canal: un amarillo
 * "puro" en pantalla (azul = 0) sigue reflejando algo de azul. Comprimimos la
 * reflectancia a [FLOOR, CEIL] antes de pasar a K/S y deshacemos el cambio al
 * volver; sin esto, un canal a cero domina cualquier mezcla.
 */
const FLOOR = 0.03;
const CEIL = 0.99;

export function reflectanceToKS(r: number): number {
  const R = FLOOR + (CEIL - FLOOR) * Math.min(1, Math.max(0, r));
  return ((1 - R) * (1 - R)) / (2 * R);
}

export function ksToReflectance(ks: number): number {
  const R = 1 + ks - Math.sqrt(ks * ks + 2 * ks);
  return Math.min(1, Math.max(0, (R - FLOOR) / (CEIL - FLOOR)));
}

export interface InkModel {
  ks: RGB; // K/S por canal
  strength: number; // fuerza tintórea relativa (1 = normal)
}

export function inkModelFromHex(hex: string, strength = 1): InkModel {
  const lin = hexToRgb(hex).map(srgbToLinear) as RGB;
  return { ks: lin.map(reflectanceToKS) as RGB, strength };
}

/**
 * Mezcla tintas. `weights` son proporciones en volumen (no hace falta que
 * sumen 1; se normalizan). Devuelve sRGB lineal.
 */
export function mixLinear(models: InkModel[], weights: number[]): RGB {
  let wsum = 0;
  for (let i = 0; i < weights.length; i++) wsum += weights[i] * models[i].strength;
  if (wsum <= 0) return [1, 1, 1];
  const out: RGB = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    let ks = 0;
    for (let i = 0; i < models.length; i++) ks += (weights[i] * models[i].strength * models[i].ks[c]) / wsum;
    out[c] = ksToReflectance(ks);
  }
  return out;
}

export function mixOklab(models: InkModel[], weights: number[]): Lab {
  return linearRgbToOklab(mixLinear(models, weights));
}

export function mixHex(models: InkModel[], weights: number[]): string {
  return rgbToHex(mixLinear(models, weights).map(linearToSrgb) as RGB);
}
