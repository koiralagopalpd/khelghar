import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.gchautari.app',
  appName: 'G CHAUTARI',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
  },
};

export default config;
