import { defineConfig } from 'vite';

// Builds the test app's web part into dist/, which Capacitor copies into the Android app.
export default defineConfig({
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022' },
});
