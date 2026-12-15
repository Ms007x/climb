import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.climb.personal',
  appName: 'Climb',
  webDir: 'out',
  backgroundColor: '#F4F6F7',
  ios: { contentInset: 'never', backgroundColor: '#F4F6F7', scrollEnabled: true },
  plugins: { LocalNotifications: { iconColor: '#F2622E' } },
};

export default config;
