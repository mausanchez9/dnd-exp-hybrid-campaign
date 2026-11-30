import { defineConfig } from 'vite';

// base relativa: funciona en GitHub Pages bajo /<repo>/
export default defineConfig({
  base: './',
  build: { outDir: 'dist', assetsInlineLimit: 0 },
});
