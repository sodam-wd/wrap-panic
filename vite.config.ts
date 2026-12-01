import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

// GitHub Pages project path: https://sodam-wd.github.io/wrap-panic/
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/wrap-panic/' : '/',
  plugins: [react()],
  publicDir: false,
  resolve: {
    alias: { '@shared': fileURLToPath(new URL('./shared', import.meta.url)) },
  },
  build: {
    sourcemap: false,
    target: 'es2020',
    chunkSizeWarningLimit: 1500,
  },
  server: { host: true },
  test: {
    include: ['shared/**/*.test.ts', 'src/**/*.test.ts', 'server/**/*.test.ts'],
    environment: 'node',
  },
}));
