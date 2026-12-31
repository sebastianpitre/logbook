import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';

/** Archivos del lector de placas: salen de Logbook (/ocr/…), no de un servidor ajeno, y solo se descargan al usarlo. */
function archivosOcr() {
  const deAqui = createRequire(import.meta.url);
  const base = path.dirname(deAqui.resolve('tesseract.js/package.json'));
  const nucleo = path.dirname(createRequire(path.join(base, 'package.json')).resolve('tesseract.js-core/package.json'));
  const idioma = path.dirname(deAqui.resolve('@tesseract.js-data/eng/package.json'));
  return {
    name: 'archivos-ocr',
    apply: 'build',
    closeBundle() {
      const destino = path.resolve(__dirname, 'dist/ocr');
      fs.mkdirSync(destino, { recursive: true });
      const copiar = (de) => fs.copyFileSync(de, path.join(destino, path.basename(de)));
      copiar(path.join(base, 'dist/worker.min.js'));
      for (const f of fs.readdirSync(nucleo)) if (/-lstm\.wasm\.js$/.test(f)) copiar(path.join(nucleo, f));
      copiar(path.join(idioma, '4.0.0_best_int/eng.traineddata.gz'));
    },
  };
}

export default defineConfig({
  plugins: [react(), archivosOcr()],
  resolve: { alias: { '@logica': path.resolve(__dirname, '../server/src/logic') } },
  server: { port: 5173, proxy: { '/api': { target: 'http://localhost:3000', changeOrigin: false } }, fs: { allow: ['..'] } },
  // Fecha de compilación: dice en el registro de errores qué versión tenía el equipo
  define: { 'import.meta.env.VITE_VERSION': JSON.stringify(new Date().toISOString().slice(0, 16)) },
  build: { outDir: 'dist', chunkSizeWarningLimit: 900,
    // React y el enrutador casi no cambian: van aparte para no volver a descargarlos en cada actualización
    rollupOptions: { output: { manualChunks: (id) => (/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//.test(id) ? 'base' : undefined) } } },
});
