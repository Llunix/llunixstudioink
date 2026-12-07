import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractPalette, sampleAt, oklabToHex, hexToOklab, deltaE, hexToRgb } from '../index.ts';

/** Imagen sintética: fondo + rectángulos de colores. */
function image(w: number, h: number, bg: string, rects: { hex: string; x: number; y: number; w: number; h: number }[]) {
  const data = new Uint8ClampedArray(w * h * 4);
  const put = (x: number, y: number, hex: string) => {
    const [r, g, b] = hexToRgb(hex).map((v) => Math.round(v * 255));
    const i = (y * w + x) * 4;
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) put(x, y, bg);
  for (const rc of rects) for (let y = rc.y; y < rc.y + rc.h; y++) for (let x = rc.x; x < rc.x + rc.w; x++) put(x, y, rc.hex);
  return data;
}

test('OKLab ida y vuelta', () => {
  for (const hex of ['#c4161c', '#1d3f9a', '#f6c800', '#808080', '#ffffff', '#000000']) {
    assert.equal(oklabToHex(hexToOklab(hex)), hex);
  }
});

test('encuentra los colores de un diseño y marca el fondo blanco', () => {
  const data = image(200, 200, '#ffffff', [
    { hex: '#c4161c', x: 20, y: 20, w: 60, h: 60 },
    { hex: '#1d3f9a', x: 100, y: 20, w: 60, h: 60 },
    { hex: '#f6c800', x: 20, y: 110, w: 60, h: 60 },
    { hex: '#111111', x: 100, y: 110, w: 30, h: 60 },
  ]);
  const pal = extractPalette(data, 200, 200, { colors: 4 });
  for (const hex of ['#c4161c', '#1d3f9a', '#f6c800', '#111111', '#ffffff']) {
    const near = pal.find((c) => deltaE(c.lab, hexToOklab(hex)) < 2);
    assert.ok(near, `falta ${hex}: ${pal.map((c) => c.hex).join(' ')}`);
  }
  const bg = pal.filter((c) => c.isBackground);
  assert.equal(bg.length, 1);
  assert.ok(deltaE(bg[0].lab, hexToOklab('#ffffff')) < 2);
  const sum = pal.reduce((a, c) => a + c.share, 0);
  assert.ok(sum > 0.98 && sum <= 1.0001);
});

test('no inventa colores si la imagen tiene menos de los pedidos', () => {
  const data = image(50, 50, '#ffffff', [{ hex: '#c4161c', x: 10, y: 10, w: 30, h: 30 }]);
  const pal = extractPalette(data, 50, 50, { colors: 8 });
  assert.equal(pal.length, 2);
});

test('misma foto, misma paleta', () => {
  const data = image(120, 80, '#eeeeee', [{ hex: '#2a7f3b', x: 5, y: 5, w: 50, h: 50 }, { hex: '#b06030', x: 60, y: 20, w: 40, h: 40 }]);
  assert.deepEqual(extractPalette(data, 120, 80).map((c) => c.hex), extractPalette(data, 120, 80).map((c) => c.hex));
});

test('ignora píxeles transparentes', () => {
  const data = image(40, 40, '#c4161c', []);
  for (let i = 0; i < 40 * 20 * 4; i += 4) data[i + 3] = 0;
  const pal = extractPalette(data, 40, 40, { colors: 4 });
  assert.equal(pal.length, 1);
  assert.equal(pal[0].hex, '#c4161c');
});

test('sampleAt promedia el círculo tocado', () => {
  const data = image(30, 30, '#1d3f9a', []);
  assert.equal(sampleAt(data, 30, 30, 15, 15, 4), '#1d3f9a');
});

/** Fondo tipo piel sintética con luz desigual (centro más claro) y grano. */
function skinPhoto(w: number, h: number) {
  const data = new Uint8ClampedArray(w * h * 4);
  let seed = 7;
  const noise = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff - 0.5) * 14;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = (x / w) * 0.6 + (y / h) * 0.4;
    const v = 1 - 0.5 * (((x - w / 2) / (w / 2)) ** 2 + ((y - h / 2) / (h / 2)) ** 2) / 2;
    const i = (y * w + x) * 4;
    data[i] = (240 - 60 * t) * v + noise(); data[i + 1] = (215 - 70 * t) * v + noise(); data[i + 2] = (190 - 70 * t) * v + noise(); data[i + 3] = 255;
  }
  const rect = (hex: string, x0: number, y0: number, rw: number, rh: number) => {
    const [r, g, b] = hexToRgb(hex).map((v) => Math.round(v * 255));
    for (let y = y0; y < y0 + rh; y++) for (let x = x0; x < x0 + rw; x++) { const i = (y * w + x) * 4; data[i] = r; data[i + 1] = g; data[i + 2] = b; }
  };
  rect('#c42032', 30, 40, 50, 50);
  rect('#2f7d3a', 110, 40, 60, 30);
  rect('#e8b48a', 110, 100, 30, 30); // tono piel pintado: no es fondo
  rect('#111111', 0, 140, 40, 20);   // toca el borde
  return data;
}

test('piel sintética con luz desigual: todo el fondo es fondo y no se come los colores', () => {
  const w = 200, h = 160;
  const pal = extractPalette(skinPhoto(w, h), w, h, { colors: 6 });
  const bg = pal.filter((c) => c.isBackground);
  assert.equal(bg.length, 1);
  assert.ok(bg[0].share > 0.7, `fondo ${bg[0].share}`);
  for (const hex of ['#c42032', '#2f7d3a', '#e8b48a', '#111111']) {
    assert.ok(pal.some((c) => !c.isBackground && deltaE(c.lab, hexToOklab(hex)) < 4), `falta ${hex}: ${pal.map((c) => c.hex).join(' ')}`);
  }
  // Ningún color del diseño es un trozo del fondo.
  assert.ok(pal.filter((c) => !c.isBackground).every((c) => c.share < 0.2));
});

test('un tono melocotón sobre papel blanco no se toma por fondo', () => {
  const data = image(100, 100, '#fbf9f4', [{ hex: '#e8b48a', x: 30, y: 30, w: 40, h: 40 }]);
  const pal = extractPalette(data, 100, 100, { colors: 3 });
  assert.ok(pal.some((c) => !c.isBackground && deltaE(c.lab, hexToOklab('#e8b48a')) < 2));
});

test('labelPixels y regionMarks: cada zona recibe su color y un número dentro', async () => {
  const { labelPixels, regionMarks } = await import('../index.ts');
  const data = image(200, 100, '#ffffff', [{ hex: '#c4161c', x: 10, y: 10, w: 80, h: 80 }, { hex: '#1d3f9a', x: 110, y: 10, w: 80, h: 80 }]);
  const pal = extractPalette(data, 200, 100, { colors: 2 });
  const labels = labelPixels(data, 200, 100, pal);
  const red = pal.findIndex((c) => deltaE(c.lab, hexToOklab('#c4161c')) < 2);
  const blue = pal.findIndex((c) => deltaE(c.lab, hexToOklab('#1d3f9a')) < 2);
  const bg = pal.findIndex((c) => c.isBackground);
  assert.equal(labels[50 * 200 + 50], red);
  assert.equal(labels[50 * 200 + 150], blue);
  assert.equal(labels[5 * 200 + 100], bg);
  const marks = regionMarks(labels, 200, 100);
  const mr = marks.find((m) => m.label === red)!;
  assert.ok(mr.x > 10 && mr.x < 90 && mr.y > 10 && mr.y < 90, JSON.stringify(mr));
  assert.ok(marks.some((m) => m.label === blue));
});

test('no pierde tonos vivos pequeños entre grandes zonas grises (acuarela)', () => {
  // Mucho gris en varios tonos y pequeñas manchas de color claro (≈1 % cada una).
  const greys = ['#2a2a30', '#55555d', '#80808a', '#aaaab4', '#d0d0d8'];
  const small = ['#c0ddb4', '#e9e6b9', '#dea18b', '#7fc6c4', '#6e8fbd', '#c46e88'];
  const rects = greys.map((hex, i) => ({ hex, x: 10 + i * 36, y: 10, w: 34, h: 150 }));
  small.forEach((hex, i) => rects.push({ hex, x: 10 + i * 30, y: 170, w: 18, h: 18 }));
  const data = image(200, 200, '#ffffff', rects);
  const pal = extractPalette(data, 200, 200, { colors: 5 });
  for (const hex of small) {
    const near = pal.find((c) => !c.isBackground && deltaE(c.lab, hexToOklab(hex)) < 3);
    assert.ok(near, `falta ${hex}: ${pal.map((c) => c.hex).join(' ')}`);
  }
  // Sin la opción, se queda en los 5 pedidos.
  assert.ok(extractPalette(data, 200, 200, { colors: 5, vivid: false }).filter((c) => !c.isBackground).length <= 5);
});
