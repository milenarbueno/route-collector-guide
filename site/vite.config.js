import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const paginas = ['index', 'assistente', 'coletor', 'comparar', 'explorar', 'projetos', 'metodologia'];

export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      input: Object.fromEntries(paginas.map((p) => [p, resolve(import.meta.dirname, `${p}.html`)])),
    },
  },
});
