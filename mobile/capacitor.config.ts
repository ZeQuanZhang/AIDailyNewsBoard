import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.volador.aiobserver',
  appName: 'AI观察日报',
  webDir: 'dist',
  server: {
    cleartext: true,
    androidScheme: 'http',
  },
  android: {
    allowMixedContent: true,
    backgroundColor: '#FAFBFD',
  },
  plugins: {
    StatusBar: {
      overlaysWebView: false,
      backgroundColor: '#FAFBFD',
      style: 'LIGHT',
    },
  },
};

export default config;
