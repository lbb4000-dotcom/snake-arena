import type { CapacitorConfig } from '@capacitor/cli';

/** Конфигурация Capacitor этапа 6А: Android-платформа и плагины. */
const config: CapacitorConfig = {
  appId: 'com.kuzmin.snakearena',
  appName: 'Snake Arena',
  webDir: 'dist',
  plugins: {
    // OTA полностью self-hosted (этап 6Б): автообновление выключено,
    // обновления ставятся вручную через @capgo/capacitor-updater.
    CapacitorUpdater: {
      autoUpdate: false,
    },
  },
};

export default config;