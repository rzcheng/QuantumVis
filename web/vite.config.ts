import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const page = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  base: '/QuantumVis/',
  appType: 'mpa',
  build: {
    rolldownOptions: {
      input: { index: page('./index.html'), playground: page('./playground/index.html') },
    },
  },
});
