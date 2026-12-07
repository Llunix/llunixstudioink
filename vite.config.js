import { defineConfig } from 'vite';

// base relativa: la app funciona igual en la raíz de un dominio o en una subcarpeta (p. ej. GitHub Pages).
export default defineConfig({
  base: './',
  build: { target: 'es2020' },
});
