/**
 * Безопасная обёртка над `@capgo/capacitor-updater` (этап 6Б).
 * Плагин и `@capacitor/core` подключаются динамическим импортом только на
 * нативной платформе; в браузере/Node/тестах все методы возвращают
 * безопасный no-op/unsupported без исключений и без console.error.
 * Для unit-тестов предусмотрен интерфейс `NativeUpdaterAdapter` и
 * инъекция загрузчика модулей.
 */
import { APP_VERSION } from '../version';

export type ProgressHandler = (percent: number) => void;

export interface NativeBundleInfo {
  readonly id: string;
  readonly version: string;
  readonly downloaded: string;
  readonly checksum: string;
  readonly status: string;
}

export interface NativeUpdaterAdapter {
  isSupported(): Promise<boolean>;
  current(): Promise<NativeBundleInfo | null>;
  /**
   * Версия нативного APK (`current().native`), а не веб-бандла.
   * `null` — браузер/недоступно/ошибка (вызывающий код подставляет APP_VERSION).
   */
  nativeVersion(): Promise<string | null>;
  notifyAppReady(): Promise<boolean>;
  download(
    url: string,
    version: string,
    onProgress?: ProgressHandler,
  ): Promise<NativeBundleInfo | null>;
  /**
   * Терминальная операция: `set` сразу перезагружает приложение, и Promise
   * плагина может не разрешиться. Возвращает `true`, если вызов инициирован.
   */
  set(id: string): Promise<boolean>;
  list(): Promise<NativeBundleInfo[]>;
  /**
   * Терминальная операция: `reset` перезагружает приложение, и Promise
   * плагина может не разрешиться. Возвращает `true`, если вызов инициирован.
   */
  reset(): Promise<boolean>;
}

interface PluginBundleLike {
  id?: unknown;
  version?: unknown;
  downloaded?: unknown;
  checksum?: unknown;
  status?: unknown;
}

interface PluginListenerHandleLike {
  remove(): Promise<void>;
}

interface NativePluginLike {
  notifyAppReady(): Promise<unknown>;
  download(options: { url: string; version: string }): Promise<PluginBundleLike>;
  set(options: { id: string }): Promise<unknown>;
  list(options?: { raw?: boolean }): Promise<{ bundles?: unknown }>;
  reset(options?: { toLastSuccessful?: boolean; usePendingBundle?: boolean }): Promise<unknown>;
  current(): Promise<{ bundle?: PluginBundleLike; native?: unknown }>;
  addListener(
    eventName: 'download',
    listenerFunc: (state: { percent?: unknown; bundle?: unknown }) => void,
  ): Promise<PluginListenerHandleLike>;
}

export interface NativeCoreLike {
  readonly Capacitor: { isNativePlatform(): boolean };
}

export interface NativeModules {
  readonly core: NativeCoreLike;
  readonly plugin: NativePluginLike;
}

export type NativeModuleLoader = () => Promise<NativeModules | null>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isNativePluginLike(value: unknown): value is NativePluginLike {
  if (!isRecord(value)) return false;
  return (
    typeof value.notifyAppReady === 'function' &&
    typeof value.download === 'function' &&
    typeof value.set === 'function' &&
    typeof value.list === 'function' &&
    typeof value.reset === 'function' &&
    typeof value.current === 'function' &&
    typeof value.addListener === 'function'
  );
}

function normalizeBundle(raw: unknown): NativeBundleInfo | null {
  if (!isRecord(raw)) return null;
  const bundle = raw as PluginBundleLike;
  if (typeof bundle.id !== 'string' || bundle.id.length === 0) return null;
  const version = typeof bundle.version === 'string' ? bundle.version : '';
  const downloaded = typeof bundle.downloaded === 'string' ? bundle.downloaded : '';
  const checksum = typeof bundle.checksum === 'string' ? bundle.checksum : '';
  const status = typeof bundle.status === 'string' ? bundle.status : '';
  return { id: bundle.id, version, downloaded, checksum, status };
}

async function defaultLoader(): Promise<NativeModules | null> {
  try {
    const coreModule = await import('@capacitor/core');
    if (!coreModule.Capacitor.isNativePlatform()) return null;
    const updaterModule = await import('@capgo/capacitor-updater');
    const plugin: unknown = updaterModule.CapacitorUpdater;
    if (!isNativePluginLike(plugin)) return null;
    return {
      core: { Capacitor: { isNativePlatform: () => coreModule.Capacitor.isNativePlatform() } },
      plugin,
    };
  } catch {
    return null;
  }
}

export class CapacitorUpdaterAdapter implements NativeUpdaterAdapter {
  private readonly loader: NativeModuleLoader;
  private modulesPromise: Promise<NativeModules | null> | null = null;

  constructor(loader: NativeModuleLoader = defaultLoader) {
    this.loader = loader;
  }

  private load(): Promise<NativeModules | null> {
    if (this.modulesPromise === null) {
      this.modulesPromise = this.loader().catch(() => null);
    }
    return this.modulesPromise;
  }

  private async plugin(): Promise<NativePluginLike | null> {
    const modules = await this.load();
    if (modules === null) return null;
    try {
      if (!modules.core.Capacitor.isNativePlatform()) return null;
    } catch {
      return null;
    }
    return modules.plugin;
  }

  async isSupported(): Promise<boolean> {
    return (await this.plugin()) !== null;
  }

  async current(): Promise<NativeBundleInfo | null> {
    const plugin = await this.plugin();
    if (plugin === null) return null;
    try {
      const result = await plugin.current();
      return normalizeBundle(result.bundle);
    } catch {
      return null;
    }
  }

  async nativeVersion(): Promise<string | null> {
    const plugin = await this.plugin();
    if (plugin === null) return null;
    try {
      const result = await plugin.current();
      return typeof result.native === 'string' && result.native.length > 0
        ? result.native
        : null;
    } catch {
      return null;
    }
  }

  async notifyAppReady(): Promise<boolean> {
    const plugin = await this.plugin();
    if (plugin === null) return false;
    try {
      await plugin.notifyAppReady();
      return true;
    } catch {
      return false;
    }
  }

  async download(
    url: string,
    version: string,
    onProgress?: ProgressHandler,
  ): Promise<NativeBundleInfo | null> {
    const plugin = await this.plugin();
    if (plugin === null) return null;
    let handle: PluginListenerHandleLike | null = null;
    if (onProgress !== undefined) {
      try {
        handle = await plugin.addListener('download', (state) => {
          if (state && typeof state.percent === 'number' && Number.isFinite(state.percent)) {
            try {
              onProgress(state.percent);
            } catch {
              // ошибка обработчика прогресса не должна ломать загрузку
            }
          }
        });
      } catch {
        handle = null;
      }
    }
    try {
      const bundle = await plugin.download({ url, version });
      return normalizeBundle(bundle);
    } catch {
      return null;
    } finally {
      if (handle !== null) {
        try {
          await handle.remove();
        } catch {
          // снятие слушателя не критично
        }
      }
    }
  }

  async set(id: string): Promise<boolean> {
    const plugin = await this.plugin();
    if (plugin === null) return false;
    try {
      const pending = plugin.set({ id });
      // set — терминальная операция: приложение перезагружается, и Promise
      // плагина может не разрешиться. Не ждём его и гасим возможный reject.
      void pending.catch(() => undefined);
      return true;
    } catch {
      return false;
    }
  }

  async list(): Promise<NativeBundleInfo[]> {
    const plugin = await this.plugin();
    if (plugin === null) return [];
    try {
      const result = await plugin.list();
      const raw = result.bundles;
      if (!Array.isArray(raw)) return [];
      const bundles: NativeBundleInfo[] = [];
      for (let i = 0; i < raw.length; i++) {
        const info = normalizeBundle(raw[i]);
        if (info !== null) bundles.push(info);
      }
      return bundles;
    } catch {
      return [];
    }
  }

  async reset(): Promise<boolean> {
    const plugin = await this.plugin();
    if (plugin === null) return false;
    try {
      const pending = plugin.reset();
      // reset @capgo/capacitor-updater перезагружает приложение; Promise может
      // не разрешиться, поэтому не ожидаем его.
      void pending.catch(() => undefined);
      return true;
    } catch {
      return false;
    }
  }
}

/** Общий адаптер приложения (ленивогрузящий плагин только на native). */
export const capacitorUpdaterAdapter = new CapacitorUpdaterAdapter();

export function notifyAppReady(): Promise<boolean> {
  return capacitorUpdaterAdapter.notifyAppReady();
}

export function download(
  url: string,
  version: string,
  onProgress?: ProgressHandler,
): Promise<NativeBundleInfo | null> {
  return capacitorUpdaterAdapter.download(url, version, onProgress);
}

export function set(id: string): Promise<boolean> {
  return capacitorUpdaterAdapter.set(id);
}

export function nativeVersion(): Promise<string | null> {
  return capacitorUpdaterAdapter.nativeVersion();
}

export function list(): Promise<NativeBundleInfo[]> {
  return capacitorUpdaterAdapter.list();
}

export function reset(): Promise<boolean> {
  return capacitorUpdaterAdapter.reset();
}

/**
 * Нативная версия APK для проверки `minNativeVersion` с fallback на версию
 * веб-бандла: в браузере/при ошибке/пустом native возвращается `fallback`
 * (по умолчанию `APP_VERSION`).
 */
export async function resolveNativeVersion(
  adapter: NativeUpdaterAdapter = capacitorUpdaterAdapter,
  fallback: string = APP_VERSION,
): Promise<string> {
  try {
    if (!(await adapter.isSupported())) return fallback;
    const version = await adapter.nativeVersion();
    if (version === null) return fallback;
    const trimmed = version.trim();
    return trimmed.length > 0 ? trimmed : fallback;
  } catch {
    return fallback;
  }
}
