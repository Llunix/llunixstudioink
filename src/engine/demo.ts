import { findRecipes } from './index.ts';
import type { Ink } from './types.ts';

const inks: Ink[] = [
  { id: 'blanco', name: 'Blanco', hex: '#f4f2ee' },
  { id: 'negro', name: 'Negro', hex: '#1c1c1e' },
  { id: 'rojo', name: 'Rojo', hex: '#c4161c' },
  { id: 'amarillo', name: 'Amarillo', hex: '#f6c800' },
  { id: 'azul', name: 'Azul', hex: '#1d3f9a' },
  { id: 'verde', name: 'Verde', hex: '#00804a' },
  { id: 'marron', name: 'Marrón', hex: '#6b3a1e' },
];
for (const t of process.argv.slice(2).length ? process.argv.slice(2) : ['#e08a3c', '#7a9a5a', '#d9a08a', '#5a2a6a']) {
  const r = findRecipes(t, inks);
  console.log(`\nObjetivo ${t}`);
  for (const rec of r.recipes)
    console.log(
      `  ΔE ${rec.deltaE} (${rec.quality}) → ${rec.predictedHex} | ` +
        rec.components.map((c) => `${c.name} ${c.percent}% (${c.drops} gotas)`).join(' + ') +
        (rec.warnings.length ? `\n     ! ${rec.warnings.join(' ')}` : ''),
    );
}
