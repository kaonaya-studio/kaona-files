import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'fr.lucasmoreau.kaona.files',
  appName: 'Kaona Files',
  webDir: 'dist',
  backgroundColor: '#0b0c10',
  ios: {
    contentInset: 'never',
    allowsLinkPreview: false,
    preferredContentMode: 'mobile',
    backgroundColor: '#0b0c10',
  },
  android: {
    backgroundColor: '#0b0c10',
    allowMixedContent: false,
  },
};

export default config;
