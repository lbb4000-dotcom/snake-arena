import { describe, expect, it, vi } from 'vitest';
import { APP_VERSION } from '../../src/version';
import {
  CapacitorUpdaterAdapter,
  capacitorUpdaterAdapter,
  download,
  list,
  nativeVersion,
  notifyAppReady,
  reset,
  resolveNativeVersion,
  set,
} from '../../src/updater/native';
import type { NativeModules } from '../../src/updater/native';

type FakePlugin = NativeModules['plugin'];
type DownloadListener = (state: { percent?: unknown; bundle?: unknown }) => void;

interface FakeEnv {
  plugin: FakePlugin;
  handle: { removed: number; remove(): Promise<void> };
  listeners: Map<string, DownloadListener>;
  emitDownload(percent: number): void;
  modules(native?: boolean): NativeModules;
}

function neverResolving<T>(): Promise<T> {
  return new Promise<T>(() => undefined);
}

function createFakeEnv(): FakeEnv {
  const listeners = new Map<string, DownloadListener>();
  const handle = {
    removed: 0,
    async remove(): Promise<void> {
      handle.removed += 1;
    },
  };
  const bundle = {
    id: 'bundle-1.1.0',
    version: '1.1.0',
    downloaded: '2026-12-15T12:00:00Z',
    checksum: 'sha',
    status: 'success',
  };
  const plugin: FakePlugin = {
    notifyAppReady: vi.fn(async () => ({ bundle })),
    download: vi.fn(async (options: { url: string; version: string }) => ({
      ...bundle,
      id: `bundle-${options.version}`,
      version: options.version,
    })),
    set: vi.fn(async () => undefined),
    list: vi.fn(async () => ({
      bundles: [
        { id: 'builtin', version: '1.0.0', downloaded: '2026-12-15T00:00:00Z', checksum: '', status: 'success' },
        bundle,
      ],
    })),
    reset: vi.fn(async () => undefined),
    current: vi.fn(async () => ({ bundle, native: '1.0.0' })),
    addListener: vi.fn(async (eventName: 'download', listenerFunc: DownloadListener) => {
      listeners.set(eventName, listenerFunc);
      return handle;
    }),
  };
  return {
    plugin,
    handle,
    listeners,
    emitDownload(percent: number): void {
      const listener = listeners.get('download');
      if (listener) listener({ percent, bundle });
    },
    modules(native = true): NativeModules {
      return {
        core: { Capacitor: { isNativePlatform: () => native } },
        plugin,
      };
    },
  };
}

describe('Нативный адаптер CapacitorUpdater: безопасность', () => {
  it('без нативного платформы/модулей — no-op без исключений', async () => {
    const browser = new CapacitorUpdaterAdapter(async () => null);
    expect(await browser.isSupported()).toBe(false);
    expect(await browser.notifyAppReady()).toBe(false);
    expect(await browser.download('https://example.com/dist.zip', '1.1.0')).toBeNull();
    expect(await browser.set('id')).toBe(false);
    expect(await browser.list()).toEqual([]);
    expect(await browser.reset()).toBe(false);
    expect(await browser.current()).toBeNull();
    expect(await browser.nativeVersion()).toBeNull();
  });

  it('ошибка загрузки модулей и не-native платформа не вызывают плагин', async () => {
    const failed = new CapacitorUpdaterAdapter(async () => {
      throw new Error('module missing');
    });
    expect(await failed.isSupported()).toBe(false);
    expect(await failed.list()).toEqual([]);
    expect(await failed.notifyAppReady()).toBe(false);
    expect(await failed.nativeVersion()).toBeNull();

    const env = createFakeEnv();
    const web = new CapacitorUpdaterAdapter(async () => env.modules(false));
    expect(await web.isSupported()).toBe(false);
    expect(await web.notifyAppReady()).toBe(false);
    expect(await web.download('https://example.com/dist.zip', '1.1.0')).toBeNull();
    expect(env.plugin.notifyAppReady).not.toHaveBeenCalled();
    expect(env.plugin.download).not.toHaveBeenCalled();
    expect(env.plugin.addListener).not.toHaveBeenCalled();
  });

  it('иcпользует addListener("download") и снимает слушатель после загрузки', async () => {
    const env = createFakeEnv();
    vi.mocked(env.plugin.download).mockImplementation(async (options) => {
      env.emitDownload(25);
      env.emitDownload(75.6);
      env.emitDownload(Number.NaN);
      return {
        id: 'bundle-1.1.0',
        version: options.version,
        downloaded: '2026-12-15T12:00:00Z',
        checksum: 'sha',
        status: 'success',
      };
    });
    const adapter = new CapacitorUpdaterAdapter(async () => env.modules(true));
    const percents: number[] = [];
    const bundle = await adapter.download(
      'https://lbb4000-dotcom.github.io/snake-arena/dist.zip',
      '1.1.0',
      (percent) => percents.push(percent),
    );
    expect(bundle).toEqual({
      id: 'bundle-1.1.0',
      version: '1.1.0',
      downloaded: '2026-12-15T12:00:00Z',
      checksum: 'sha',
      status: 'success',
    });
    expect(percents).toEqual([25, 75.6]);
    expect(env.plugin.addListener).toHaveBeenCalledWith('download', expect.any(Function));
    expect(env.plugin.download).toHaveBeenCalledWith({
      url: 'https://lbb4000-dotcom.github.io/snake-arena/dist.zip',
      version: '1.1.0',
    });
    expect(env.handle.removed).toBe(1);
  });

  it('ошибки загрузки/подписки не бросаются наружу', async () => {
    const listenerEnv = createFakeEnv();
    vi.mocked(listenerEnv.plugin.addListener).mockRejectedValueOnce(new Error('no listener'));
    const listenerAdapter = new CapacitorUpdaterAdapter(async () => listenerEnv.modules());
    const withBrokenListener = await listenerAdapter.download(
      'https://example.com/dist.zip',
      '1.1.0',
      () => undefined,
    );
    expect(withBrokenListener?.version).toBe('1.1.0');

    const downloadEnv = createFakeEnv();
    vi.mocked(downloadEnv.plugin.download).mockRejectedValue(new Error('download failed'));
    const downloadAdapter = new CapacitorUpdaterAdapter(async () => downloadEnv.modules());
    expect(await downloadAdapter.download('https://example.com/dist.zip', '1.1.0')).toBeNull();
  });

  it('nativeVersion() читает result.native из current(), а не версию бандла (N-1)', async () => {
    const env = createFakeEnv();
    const adapter = new CapacitorUpdaterAdapter(async () => env.modules());
    expect((await adapter.current())?.version).toBe('1.1.0');
    expect(await adapter.nativeVersion()).toBe('1.0.0');
    expect(env.plugin.current).toHaveBeenCalled();

    vi.mocked(env.plugin.current).mockResolvedValueOnce({
      bundle: {
        id: 'bundle-1.2.0',
        version: '1.2.0',
        downloaded: '2026-12-15T13:00:00Z',
        checksum: 'sha',
        status: 'success',
      },
      native: '1.1.1',
    });
    expect(await adapter.nativeVersion()).toBe('1.1.1');
  });

  it('nativeVersion()/resolveNativeVersion: браузер, пустое значение и ошибка → APP_VERSION', async () => {
    const browser = new CapacitorUpdaterAdapter(async () => null);
    expect(await browser.nativeVersion()).toBeNull();
    expect(await resolveNativeVersion(browser)).toBe(APP_VERSION);

    const env = createFakeEnv();
    const adapter = new CapacitorUpdaterAdapter(async () => env.modules());
    expect(await resolveNativeVersion(adapter)).toBe('1.0.0');

    vi.mocked(env.plugin.current)
      .mockResolvedValueOnce({ native: '' })
      .mockResolvedValueOnce({ native: '' });
    expect(await adapter.nativeVersion()).toBeNull();
    expect(await resolveNativeVersion(adapter)).toBe(APP_VERSION);

    vi.mocked(env.plugin.current)
      .mockRejectedValueOnce(new Error('current failed'))
      .mockRejectedValueOnce(new Error('current failed'));
    expect(await adapter.nativeVersion()).toBeNull();
    expect(await resolveNativeVersion(adapter)).toBe(APP_VERSION);

    const unsupported: Parameters<typeof resolveNativeVersion>[0] = {
      isSupported: async () => false,
      nativeVersion: async () => '9.9.9',
      current: async () => null,
      notifyAppReady: async () => false,
      download: async () => null,
      set: async () => false,
      list: async () => [],
      reset: async () => false,
    };
    expect(await resolveNativeVersion(unsupported)).toBe(APP_VERSION);
  });

  it('notifyAppReady/list/current работают и глотают ошибки', async () => {
    const env = createFakeEnv();
    const adapter = new CapacitorUpdaterAdapter(async () => env.modules());
    expect(await adapter.isSupported()).toBe(true);
    expect(await adapter.notifyAppReady()).toBe(true);
    expect(env.plugin.notifyAppReady).toHaveBeenCalledTimes(1);
    const bundles = await adapter.list();
    expect(bundles.map((bundle) => bundle.id)).toEqual(['builtin', 'bundle-1.1.0']);
    expect((await adapter.current())?.id).toBe('bundle-1.1.0');

    vi.mocked(env.plugin.list).mockRejectedValueOnce(new Error('list failed'));
    vi.mocked(env.plugin.current).mockRejectedValueOnce(new Error('current failed'));
    vi.mocked(env.plugin.notifyAppReady).mockRejectedValueOnce(new Error('ready failed'));
    expect(await adapter.list()).toEqual([]);
    expect(await adapter.current()).toBeNull();
    expect(await adapter.notifyAppReady()).toBe(false);
  });

  it('терминальные set/reset не ждут Promise плагина и вызывают его один раз (O-1)', async () => {
    const env = createFakeEnv();
    vi.mocked(env.plugin.set).mockReturnValueOnce(neverResolving<unknown>());
    vi.mocked(env.plugin.reset).mockReturnValueOnce(neverResolving<unknown>());
    const adapter = new CapacitorUpdaterAdapter(async () => env.modules());
    const started = Date.now();
    expect(await adapter.set('bundle-1.1.0')).toBe(true);
    expect(await adapter.reset()).toBe(true);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(env.plugin.set).toHaveBeenCalledWith({ id: 'bundle-1.1.0' });
    expect(env.plugin.reset).toHaveBeenCalledTimes(1);
  });

  it('set/reset: reject плагина проглатывается, синхронная ошибка даёт false', async () => {
    const env = createFakeEnv();
    const adapter = new CapacitorUpdaterAdapter(async () => env.modules());
    vi.mocked(env.plugin.set).mockRejectedValueOnce(new Error('set failed'));
    vi.mocked(env.plugin.reset).mockRejectedValueOnce(new Error('reset failed'));
    expect(await adapter.set('id')).toBe(true);
    expect(await adapter.reset()).toBe(true);
    await Promise.resolve();

    vi.mocked(env.plugin.set).mockImplementationOnce(() => {
      throw new Error('set sync failed');
    });
    vi.mocked(env.plugin.reset).mockImplementationOnce(() => {
      throw new Error('reset sync failed');
    });
    expect(await adapter.set('id')).toBe(false);
    expect(await adapter.reset()).toBe(false);
  });

  it('модульные обёртки в Node/browser — безопасный no-op', async () => {
    expect(typeof (await capacitorUpdaterAdapter.isSupported())).toBe('boolean');
    await expect(notifyAppReady()).resolves.toBeTypeOf('boolean');
    await expect(download('https://example.com/dist.zip', '1.1.0')).resolves.toBeNull();
    await expect(set('id')).resolves.toBe(false);
    await expect(nativeVersion()).resolves.toBeNull();
    await expect(list()).resolves.toEqual([]);
    await expect(reset()).resolves.toBe(false);
    await expect(resolveNativeVersion()).resolves.toBe(APP_VERSION);
  });
});
