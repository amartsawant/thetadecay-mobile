import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Builds the app's web part into dist/, which Capacitor copies into the Android app.
export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022' },
});
