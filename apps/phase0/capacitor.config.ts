/// <reference types="@capacitor/background-runner" />
import type { CapacitorConfig } from '@capacitor/cli';

// Phase 0 test app: a throwaway app ID, never uploaded to Play. The real app ID is chosen in
// Phase 1 once the app name is decided.
const config: CapacitorConfig = {
  appId: 'app.phase0.datatest',
  appName: 'Phase 0 data test',
  webDir: 'dist',
  plugins: {
    BackgroundRunner: {
      label: 'app.phase0.datatest.check',
      src: 'runners/background.js',
      event: 'checkIn',
      repeat: true,
      interval: 15,
      autoStart: true,
    },
  },
};

export default config;
