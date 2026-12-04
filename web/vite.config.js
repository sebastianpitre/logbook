import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@logica': path.resolve(__dirname, '../server/src/logic') } },
  server: { port: 5173, proxy: { '/api': { target: 'http://localhost:3000', changeOrigin: false } }, fs: { allow: ['..'] } },
  build: { outDir: 'dist', chunkSizeWarningLimit: 900 },
});
