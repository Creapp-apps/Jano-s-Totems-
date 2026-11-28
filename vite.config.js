import { defineConfig } from 'vite';

// App 100% cliente (canvas). Sin backend. Build estático a /dist, deployable en Vercel.
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    target: 'es2019',
  },
});
