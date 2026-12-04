import { defineConfig } from 'vitest/config';
// Las pruebas de API comparten la base de datos de prueba: se ejecutan una tras otra.
export default defineConfig({ test: { fileParallelism: false, testTimeout: 20000, hookTimeout: 30000 } });
