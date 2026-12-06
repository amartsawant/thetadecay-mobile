import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Builds the app's web part into dist/, which Capacitor copies into the Android app.
export default defineConfig({
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true, target: 'es2022' },
  // Desktop development only: send API calls through Vite to a local server, so the browser
  // needs no CORS. On a phone the app calls VITE_API_URL directly through the native client.
  server: { proxy: { '/v1': 'http://localhost:4000' } },
});
