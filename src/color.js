// Utilidades de color y cálculo de recetas ORIENTATIVAS.
// Suposición: modelo Kubelka-Munk simplificado (una constante, por canal RGB)
// a partir del color de muestra de cada tinta. No conoce los pigmentos reales,
// así que el resultado es solo un punto de partida.

export function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex([r, g, b]) {
  return '#' + [r, g, b].map(v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
}

const toLin = c => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const fromLin = c => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

export function hexToLinear(hex) { return hexToRgb(hex).map(toLin); }
export function linearToHex(lin) { return rgbToHex(lin.map(fromLin)); }

// Lineal sRGB -> XYZ (D65) -> Lab
const WHITE = [0.95047, 1, 1.08883];
export function linearToLab([r, g, b]) {
  const x = 0.4124 * r + 0.3576 * g + 0.1805 * b;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const z = 0.0193 * r + 0.1192 * g + 0.9505 * b;
  const f = t => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const [fx, fy, fz] = [x / WHITE[0], y / WHITE[1], z / WHITE[2]].map(f);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
export function hexToLab(hex) { return linearToLab(hexToLinear(hex)); }

export function labToHex([L, a, b]) {
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const inv = t => (t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) / (24389 / 27));
  const x = inv(fx) * WHITE[0], y = inv(fy) * WHITE[1], z = inv(fz) * WHITE[2];
  const r = 3.2406 * x - 1.5372 * y - 0.4986 * z;
  const g = -0.9689 * x + 1.8758 * y + 0.0415 * z;
  const bl = 0.0557 * x - 0.2040 * y + 1.0570 * z;
  return linearToHex([r, g, bl].map(v => Math.min(1, Math.max(0, v))));
}

// CIEDE2000
export function deltaE(l1, l2) {
  const [L1, a1, b1] = l1, [L2, a2, b2] = l2;
  const rad = Math.PI / 180, deg = 180 / Math.PI;
  const C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2), Cb = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)));
  const a1p = (1 + G) * a1, a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1), C2p = Math.hypot(a2p, b2);
  const hp = (b, a) => { if (a === 0 && b === 0) return 0; const h = Math.atan2(b, a) * deg; return h < 0 ? h + 360 : h; };
  const h1p = hp(b1, a1p), h2p = hp(b2, a2p);
  const dLp = L2 - L1, dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) { dhp = h2p - h1p; if (dhp > 180) dhp -= 360; else if (dhp < -180) dhp += 360; }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp / 2) * rad);
  const Lbp = (L1 + L2) / 2, Cbp = (C1p + C2p) / 2;
  let hbp = h1p + h2p;
  if (C1p * C2p !== 0) { hbp = Math.abs(h1p - h2p) > 180 ? (h1p + h2p + (h1p + h2p < 360 ? 360 : -360)) / 2 : (h1p + h2p) / 2; }
  const T = 1 - 0.17 * Math.cos((hbp - 30) * rad) + 0.24 * Math.cos(2 * hbp * rad) + 0.32 * Math.cos((3 * hbp + 6) * rad) - 0.2 * Math.cos((4 * hbp - 63) * rad);
  const dTh = 30 * Math.exp(-(((hbp - 275) / 25) ** 2));
  const Rc = 2 * Math.sqrt(Cbp ** 7 / (Cbp ** 7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lbp - 50) ** 2) / Math.sqrt(20 + (Lbp - 50) ** 2);
  const Sc = 1 + 0.045 * Cbp, Sh = 1 + 0.015 * Cbp * T;
  const Rt = -Math.sin(2 * dTh * rad) * Rc;
  return Math.sqrt((dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh));
}

// Kubelka-Munk: reflectancia <-> K/S
// Suelo de reflectancia 0.03: evita que una tinta muy saturada "domine" con un 1 %.
const R_FLOOR = 0.03;
const ks = R => { R = Math.min(1, Math.max(R_FLOOR, R)); return (1 - R) ** 2 / (2 * R); };
const ksToR = k => 1 + k - Math.sqrt(k * k + 2 * k);

/** Mezcla tintas (cada una con .ks precalculado) según pesos que suman 1. Devuelve RGB lineal. */
function mixKS(parts) {
  if (parts.length === 1) return parts[0].ink.lin; // tinta pura: su propio color exacto
  const out = [0, 0, 0];
  for (const { ink, w } of parts) for (let c = 0; c < 3; c++) out[c] += w * ink.ks[c];
  return out.map(ksToR);
}

export function predictHex(parts) { // parts: [{hex, pct}]
  const prepared = parts.filter(p => p.pct > 0).map(p => { const lin = hexToLinear(p.hex); return { ink: { lin, ks: lin.map(ks) }, w: p.pct / 100 }; });
  return linearToHex(mixKS(prepared));
}

/**
 * Busca combinaciones de 1 a `maxInks` tintas que se acerquen al color objetivo.
 * targetLab: Lab del objetivo. Devuelve hasta `count` opciones con distinto juego de tintas.
 */
// Cada tinta de una mezcla lleva al menos un 2 % (≈1 gota de cada 50).
const MIN_PCT = 2;

export function solveRecipe(inks, targetLab, { maxInks = 3, count = 3 } = {}) {
  const prepared = inks.map(i => { const lin = hexToLinear(i.hex); return { ...i, lin, ks: lin.map(ks) }; });
  const score = parts => deltaE(linearToLab(mixKS(parts)), targetLab);
  const results = [];

  // Para muchas tintas, limitamos las combinaciones de 3 a las más prometedoras.
  const ranked = prepared.map(ink => ({ ink, d: score([{ ink, w: 1 }]) })).sort((a, b) => a.d - b.d);
  ranked.forEach(({ ink, d }) => results.push({ parts: [{ ink, w: 1 }], d }));

  const n = prepared.length;
  if (maxInks >= 2) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    let best = null;
    for (let s = MIN_PCT; s <= 100 - MIN_PCT; s++) {
      const parts = [{ ink: prepared[i], w: s / 100 }, { ink: prepared[j], w: 1 - s / 100 }];
      const d = score(parts);
      if (!best || d < best.d) best = { parts, d };
    }
    results.push(best);
  }

  if (maxInks >= 3 && n >= 3) {
    const pool = n <= 18 ? prepared : ranked.slice(0, 12).map(r => r.ink).concat(
      prepared.filter(p => !ranked.slice(0, 12).some(r => r.ink === p)).slice(0, 6));
    const m = pool.length;
    for (let i = 0; i < m; i++) for (let j = i + 1; j < m; j++) for (let k = j + 1; k < m; k++) {
      let best = null;
      for (let a = 5; a < 100; a += 5) for (let b = 5; a + b < 100; b += 5) {
        const parts = [{ ink: pool[i], w: a / 100 }, { ink: pool[j], w: b / 100 }, { ink: pool[k], w: (100 - a - b) / 100 }];
        const d = score(parts);
        if (!best || d < best.d) best = { parts, d, a, b };
      }
      // refinado a 1 %
      let { a, b } = best;
      for (let da = -4; da <= 4; da++) for (let db = -4; db <= 4; db++) {
        const A = a + da, B = b + db;
        if (A < MIN_PCT || B < MIN_PCT || A + B > 100 - MIN_PCT) continue;
        const parts = [{ ink: pool[i], w: A / 100 }, { ink: pool[j], w: B / 100 }, { ink: pool[k], w: (100 - A - B) / 100 }];
        const d = score(parts);
        if (d < best.d) best = { parts, d, a: A, b: B };
      }
      results.push(best);
    }
  }

  // Preferimos menos tintas si la mejora es pequeña (< 1 ΔE por tinta extra)
  results.forEach(r => { r.rank = r.d + (r.parts.length - 1) * 1; });
  results.sort((x, y) => x.rank - y.rank);

  const chosen = [], seen = new Set();
  for (const r of results) {
    const key = r.parts.map(p => p.ink.id).sort().join('|');
    if (seen.has(key)) continue;
    // No ofrecemos alternativas mucho peores que la mejor
    if (chosen.length && r.d > chosen[0].deltaE * 2 + 5) continue;
    seen.add(key);
    chosen.push({
      deltaE: r.d,
      predictedHex: linearToHex(mixKS(r.parts)),
      parts: r.parts.map(p => ({ inkId: p.ink.id, name: p.ink.name, brand: p.ink.brand || '', hex: p.ink.hex, pct: Math.round(p.w * 100) }))
        .sort((a, b) => b.pct - a.pct),
    });
    if (chosen.length >= count) break;
  }
  chosen.forEach(fixPercents);
  return chosen;
}

function fixPercents(r) {
  const diff = 100 - r.parts.reduce((s, p) => s + p.pct, 0);
  if (diff) r.parts[0].pct += diff;
}

/** Reparte un total de gotas por el método del mayor resto; cada tinta usada recibe al menos 1 gota. */
export function toDrops(parts, total) {
  total = Math.max(parts.length, Math.round(total));
  const raw = parts.map(p => (p.pct / 100) * total);
  const drops = raw.map(r => Math.max(1, Math.floor(r)));
  let left = total - drops.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, rem: r - Math.floor(r) })).sort((a, b) => b.rem - a.rem);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) drops[order[k].i]++;
  while (left < 0) { // demasiados por los mínimos de 1
    const i = drops.indexOf(Math.max(...drops)); drops[i]--; left++;
  }
  return drops;
}

export function matchLabel(d) {
  if (d < 2) return { text: 'Muy cercano', cls: 'good' };
  if (d < 5) return { text: 'Cercano', cls: 'ok' };
  if (d < 10) return { text: 'Aproximado', cls: 'meh' };
  return { text: 'Lejano: quizá falta una tinta adecuada', cls: 'bad' };
}

/** Color de texto legible sobre un fondo. */
export function textOn(hex) { return hexToLab(hex)[0] > 60 ? '#111' : '#fff'; }
