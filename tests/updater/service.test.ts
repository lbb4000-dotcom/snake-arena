import { describe, expect, it } from 'vitest';
import {
  DIST_ZIP_URL,
  GITHUB_PAGES_BASE_URL,
  MANIFEST_TIMEOUT_MS,
  MANIFEST_URL,
} from '../../src/updater/config';
import { UpdateService } from '../../src/updater/service';
import type { UpdateManifest } from '../../src/updater/manifest';
import type { NativeUpdaterAdapter } from '../../src/updater/native';
import type { NativeBundleInfo } from '../../src/updater/native';
import { APP_VERSION } from '../../src/version';

function makeManifest(overrides: Partial<UpdateManifest> = {}): UpdateManifest {
  return {
    version: '1.1.0',
    currentVersion: '1.0.0',
    minNativeVersion: '1.0.0',
    date: '2026-12-15T12:00:00Z',
    changelog: 'Новые бонусы и оптимизация',
    url: DIST_ZIP_URL,
    ios: '1.0.0',
    android: '1.0.0',
    assets: ['dist.zip'],
    ...overrides,
  };
}

interface FakeAdapterOptions {
  supported?: boolean;
  download?: (
    url: string,
    version: string,
    onProgress?: (percent: number) => void,
  ) => Promise<NativeBundleInfo | null>;
  list?: () => Promise<NativeBundleInfo[]>;
  current?: () => Promise<NativeBundleInfo | null>;
  nativeVersion?: string | null;
  setResult?: boolean;
  resetResult?: boolean;
  notifyResult?: boolean;
  notifyThrows?: boolean;
}

function createFakeAdapter(options: FakeAdapterOptions = {}): {
  adapter: NativeUpdaterAdapter;
  calls: string[];
} {
  const calls: string[] = [];
  const adapter: NativeUpdaterAdapter = {
    isSupported: async () => {
      calls.push('isSupported');
      return options.supported ?? true;
    },
    current: async () => {
      calls.push('current');
      if (options.current) return options.current();
      return null;
    },
    nativeVersion: async () => {
      calls.push('nativeVersion');
      return options.nativeVersion ?? null;
    },
    notifyAppReady: async () => {
      calls.push('notifyAppReady');
      if (options.notifyThrows) throw new Error('notify failed');
      return options.notifyResult ?? true;
    },
    download: async (url, version, onProgress) => {
      calls.push('download');
      if (options.download) return options.download(url, version, onProgress);
      return {
        id: `bundle-${version}`,
        version,
        downloaded: '2026-12-15T12:00:00Z',
        checksum: 'sha',
        status: 'success',
      };
    },
    set: async (id) => {
      calls.push(`set:${id}`);
      return options.setResult ?? true;
    },
    list: async () => {
      calls.push('list');
      if (options.list) return options.list();
      return [];
    },
    reset: async () => {
      calls.push('reset');
      return options.resetResult ?? true;
    },
  };
  return { adapter, calls };
}

function bundle(
  id: string,
  version: string,
  status: string,
  downloaded: string,
): NativeBundleInfo {
  return { id, version, status, downloaded, checksum: '' };
}

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

describe('Конфигурация OTA', () => {
  it('фиксирует базу GitHub Pages, urls и таймаут 3.5 с', () => {
    expect(GITHUB_PAGES_BASE_URL).toBe('https://lbb4000-dotcom.github.io/snake-arena/');
    expect(MANIFEST_URL).toBe('https://lbb4000-dotcom.github.io/snake-arena/manifest.json');
    expect(DIST_ZIP_URL).toBe('https://lbb4000-dotcom.github.io/snake-arena/dist.zip');
    expect(MANIFEST_TIMEOUT_MS).toBe(3500);
  });
});

describe('UpdateService.check: манифест и оффлайн', () => {
  it('available: передаёт signal AbortSignal.timeout и возвращает манифест', async () => {
    const manifest = makeManifest();
    const seen: { url: string; signal: AbortSignal | null } = { url: '', signal: null };
    const fetchImpl: typeof fetch = async (input, init) => {
      seen.url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      seen.signal = init?.signal ?? null;
      return jsonResponse(manifest);
    };
    const { adapter } = createFakeAdapter();
    const service = new UpdateService({ adapter, fetchImpl });
    const result = await service.check('1.0.0', '1.0.0');
    expect(result).toEqual({ status: 'available', manifest });
    expect(seen.url).toBe(MANIFEST_URL);
    expect(seen.signal).toBeInstanceOf(AbortSignal);
    expect(seen.signal?.aborted).toBe(false);
  });

  it('none: версия равна или старее текущей', async () => {
    const { adapter } = createFakeAdapter();
    const equal = new UpdateService({
      adapter,
      fetchImpl: async () => jsonResponse(makeManifest({ version: '1.0.0' })),
    });
    expect(await equal.check('1.0.0', '1.0.0')).toEqual({ status: 'none' });
    const older = new UpdateService({
      adapter,
      fetchImpl: async () => jsonResponse(makeManifest({ version: '0.9.9' })),
    });
    expect(await older.check('1.0.0', '1.0.0')).toEqual({ status: 'none' });
  });

  it('blocked: minNativeVersion выше нативной версии', async () => {
    const manifest = makeManifest({ minNativeVersion: '2.0.0' });
    const { adapter } = createFakeAdapter();
    const service = new UpdateService({
      adapter,
      fetchImpl: async () => jsonResponse(manifest),
    });
    expect(await service.check('1.0.0', '1.0.0')).toEqual({ status: 'blocked', manifest });
    expect(await service.check('1.0.0', '2.0.0')).toEqual({
      status: 'available',
      manifest,
    });
    expect(await service.check('1.0.0', 'not-a-version')).toEqual({
      status: 'blocked',
      manifest,
    });
  });

  it('N-1: minNativeVersion сравнивается с native APK из current(), а не с веб-бандлом', async () => {
    const manifest = makeManifest({ version: '1.2.0', minNativeVersion: '1.1.0' });
    const oldNative = createFakeAdapter({ nativeVersion: '1.0.0' });
    const oldService = new UpdateService({
      adapter: oldNative.adapter,
      fetchImpl: async () => jsonResponse(manifest),
    });
    const oldNativeVersion = await oldService.nativeVersion();
    expect(oldNativeVersion).toBe('1.0.0');
    expect(oldNative.calls).toEqual(['isSupported', 'nativeVersion']);
    // После OTA веб-бандл уже 1.1.0, но APK всё ещё 1.0.0 → обновление blocked.
    expect(await oldService.check('1.1.0', oldNativeVersion)).toEqual({
      status: 'blocked',
      manifest,
    });

    const newNative = createFakeAdapter({ nativeVersion: '1.1.1' });
    const newService = new UpdateService({
      adapter: newNative.adapter,
      fetchImpl: async () => jsonResponse(manifest),
    });
    expect(await newService.check('1.1.0', await newService.nativeVersion())).toEqual({
      status: 'available',
      manifest,
    });

    const browser = createFakeAdapter({ supported: false, nativeVersion: '9.9.9' });
    expect(await new UpdateService({ adapter: browser.adapter }).nativeVersion()).toBe(
      APP_VERSION,
    );
    const noNative = createFakeAdapter({ nativeVersion: null });
    expect(await new UpdateService({ adapter: noNative.adapter }).nativeVersion()).toBe(
      APP_VERSION,
    );
  });

  it('offline: сеть/таймаут/оффлайн/не-2xx — тихий результат', async () => {
    const { adapter } = createFakeAdapter();
    const rejected = new UpdateService({
      adapter,
      fetchImpl: async () => {
        throw new TypeError('network down');
      },
    });
    expect(await rejected.check('1.0.0', '1.0.0')).toEqual({ status: 'offline' });
    const notFound = new UpdateService({
      adapter,
      fetchImpl: async () => new Response('not found', { status: 404 }),
    });
    expect(await notFound.check('1.0.0', '1.0.0')).toEqual({ status: 'offline' });
    const noFetch = new UpdateService({ adapter, fetchImpl: null });
    expect(await noFetch.check('1.0.0', '1.0.0')).toEqual({ status: 'offline' });
  });

  it('timeout: короткий таймаут даёт offline даже если fetch игнорирует signal', async () => {
    const { adapter } = createFakeAdapter();
    const hanging: typeof fetch = () => new Promise<Response>(() => undefined);
    const service = new UpdateService({ adapter, fetchImpl: hanging, timeoutMs: 25 });
    const started = Date.now();
    const result = await service.check('1.0.0', '1.0.0', { timeoutMs: 25 });
    const elapsed = Date.now() - started;
    expect(result).toEqual({ status: 'offline' });
    expect(elapsed).toBeLessThan(1000);
  });

  it('timeout: abort signal прерывает fetch и таймер очищается', async () => {
    const { adapter } = createFakeAdapter();
    let aborted = false;
    const fetchImpl: typeof fetch = (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        if (!signal) {
          reject(new Error('no signal'));
          return;
        }
        signal.addEventListener(
          'abort',
          () => {
            aborted = true;
            reject(new DOMException('Aborted', 'AbortError'));
          },
          { once: true },
        );
      });
    const service = new UpdateService({ adapter, fetchImpl, timeoutMs: 20 });
    expect(await service.check('1.0.0', '1.0.0')).toEqual({ status: 'offline' });
    expect(aborted).toBe(true);
  });

  it('invalid: битый JSON и неверная схема манифеста', async () => {
    const { adapter } = createFakeAdapter();
    const badJson = new UpdateService({
      adapter,
      fetchImpl: async () => new Response('{oops', { status: 200 }),
    });
    expect(await badJson.check('1.0.0', '1.0.0')).toEqual({ status: 'invalid' });
    const noUrl = new UpdateService({
      adapter,
      fetchImpl: async () =>
        jsonResponse({
          version: '1.1.0',
          currentVersion: '1.0.0',
          minNativeVersion: '1.0.0',
          date: '2026-12-15',
          changelog: 'x',
          ios: '1.0.0',
          android: '1.0.0',
          assets: ['dist.zip'],
        }),
    });
    expect(await noUrl.check('1.0.0', '1.0.0')).toEqual({ status: 'invalid' });
    const httpUrl = new UpdateService({
      adapter,
      fetchImpl: async () =>
        jsonResponse(makeManifest({ url: 'http://example.com/dist.zip' })),
    });
    expect(await httpUrl.check('1.0.0', '1.0.0')).toEqual({ status: 'invalid' });
  });

  it('поддерживает переопределение manifestUrl и timeoutMs в opts', async () => {
    let seenUrl = '';
    const { adapter } = createFakeAdapter();
    const service = new UpdateService({
      adapter,
      fetchImpl: async (input) => {
        seenUrl = String(input);
        return jsonResponse(makeManifest());
      },
    });
    await service.check('1.0.0', '1.0.0', { manifestUrl: 'https://example.com/manifest.json' });
    expect(seenUrl).toBe('https://example.com/manifest.json');
  });
});

describe('UpdateService.downloadAndApply', () => {
  it('native: download → set, статус applying, без reload (O-1)', async () => {
    const { adapter, calls } = createFakeAdapter({
      download: async (_url, version, onProgress) => {
        onProgress?.(-5);
        onProgress?.(50.6);
        onProgress?.(50.6);
        onProgress?.(150);
        onProgress?.(Number.NaN);
        onProgress?.(200);
        return bundle(`bundle-${version}`, version, 'success', '2026-12-15T12:00:00Z');
      },
    });
    const service = new UpdateService({ adapter });
    const percents: number[] = [];
    const result = await service.downloadAndApply(makeManifest(), (percent) =>
      percents.push(percent),
    );
    expect(result).toEqual({
      status: 'applying',
      bundleId: 'bundle-1.1.0',
      version: '1.1.0',
    });
    expect(percents).toEqual([0, 51, 100]);
    expect(calls).toEqual(['isSupported', 'download', 'set:bundle-1.1.0']);
  });

  it('передаёт в download url и version из манифеста', async () => {
    let seenUrl = '';
    let seenVersion = '';
    const { adapter } = createFakeAdapter({
      download: async (url, version) => {
        seenUrl = url;
        seenVersion = version;
        return bundle('b1', version, 'success', '2026-12-15T12:00:00Z');
      },
    });
    const service = new UpdateService({ adapter });
    await service.downloadAndApply(makeManifest({ url: 'https://example.com/a.zip', version: '2.0.0' }));
    expect(seenUrl).toBe('https://example.com/a.zip');
    expect(seenVersion).toBe('2.0.0');
  });

  it('ошибки download и синхронного set → error с причиной', async () => {
    const nullDownload = createFakeAdapter({
      download: async () => null,
    });
    expect(
      await new UpdateService({ adapter: nullDownload.adapter }).downloadAndApply(makeManifest()),
    ).toEqual({ status: 'error', reason: 'download-failed' });

    const throwDownload = createFakeAdapter({
      download: async () => {
        throw new Error('boom');
      },
    });
    expect(
      await new UpdateService({ adapter: throwDownload.adapter }).downloadAndApply(makeManifest()),
    ).toEqual({ status: 'error', reason: 'boom' });

    const base = createFakeAdapter();
    const setThrows: NativeUpdaterAdapter = {
      ...base.adapter,
      set: () => {
        throw new Error('set sync failed');
      },
    };
    expect(
      await new UpdateService({ adapter: setThrows }).downloadAndApply(makeManifest()),
    ).toEqual({ status: 'error', reason: 'set-failed' });
  });

  it('O-1: set не разрешается — downloadAndApply не зависает и возвращает applying', async () => {
    const base = createFakeAdapter();
    const adapter: NativeUpdaterAdapter = {
      ...base.adapter,
      set: (id) => {
        base.calls.push(`set:${id}`);
        return new Promise<boolean>(() => undefined);
      },
    };
    const service = new UpdateService({ adapter });
    const started = Date.now();
    const result = await service.downloadAndApply(makeManifest());
    expect(result).toEqual({
      status: 'applying',
      bundleId: 'bundle-1.1.0',
      version: '1.1.0',
    });
    expect(Date.now() - started).toBeLessThan(1000);
    expect(base.calls).toContain('set:bundle-1.1.0');
  });

  it('в браузере (unsupported) возвращает unsupported без вызовов плагина', async () => {
    const { adapter, calls } = createFakeAdapter({ supported: false });
    const service = new UpdateService({ adapter });
    expect(await service.downloadAndApply(makeManifest())).toEqual({ status: 'unsupported' });
    expect(calls).toEqual(['isSupported']);
  });

  it('ошибка обработчика прогресса не ломает загрузку', async () => {
    const { adapter } = createFakeAdapter({
      download: async (_url, version, onProgress) => {
        onProgress?.(50);
        onProgress?.(100);
        return bundle('b1', version, 'success', '2026-12-15T12:00:00Z');
      },
    });
    const service = new UpdateService({ adapter });
    const result = await service.downloadAndApply(makeManifest(), () => {
      throw new Error('listener failed');
    });
    expect(result.status).toBe('applying');
  });
});

describe('UpdateService.listBundles / rollbackPrevious / resetToBuiltin', () => {
  it('listBundles: native-список, unsupported и ошибка', async () => {
    const items = [
      bundle('builtin', '1.0.0', 'success', '2026-12-15T00:00:00Z'),
      bundle('b2', '1.1.0', 'success', '2026-12-15T12:00:00Z'),
    ];
    const ok = createFakeAdapter({ list: async () => items });
    expect(await new UpdateService({ adapter: ok.adapter }).listBundles()).toEqual({
      status: 'ok',
      bundles: items,
    });
    const browser = createFakeAdapter({ supported: false });
    expect(await new UpdateService({ adapter: browser.adapter }).listBundles()).toEqual({
      status: 'unsupported',
      bundles: [],
    });
    const failed = createFakeAdapter({
      list: async () => {
        throw new Error('list failed');
      },
    });
    expect(await new UpdateService({ adapter: failed.adapter }).listBundles()).toEqual({
      status: 'error',
      bundles: [],
      reason: 'list failed',
    });
  });

  it('rollbackPrevious: выбирает предыдущий сохранённый пакет и вызывает set без reload', async () => {
    const list = [
      bundle('builtin', '1.0.0', 'success', '2026-12-15T00:00:00Z'),
      bundle('b1', '1.0.1', 'success', '2026-12-15T10:00:00Z'),
      bundle('b2', '1.1.0', 'success', '2026-12-15T12:00:00Z'),
      bundle('bad', '1.2.0', 'error', '2026-12-15T13:00:00Z'),
    ];
    const { adapter, calls } = createFakeAdapter({
      list: async () => list,
      current: async () => list[2] ?? null,
    });
    const service = new UpdateService({ adapter });
    const result = await service.rollbackPrevious();
    expect(result).toEqual({ status: 'applying', bundleId: 'b1', version: '1.0.1' });
    expect(calls).toEqual(['isSupported', 'list', 'current', 'set:b1']);
  });

  it('rollbackPrevious: нечего откатывать / синхронная ошибка set / browser', async () => {
    const builtin = [bundle('builtin', '1.0.0', 'success', '2026-12-15T00:00:00Z')];
    const noPrevious = createFakeAdapter({ list: async () => builtin });
    expect(
      await new UpdateService({ adapter: noPrevious.adapter }).rollbackPrevious(),
    ).toEqual({ status: 'error', reason: 'no-previous-bundle' });

    const setFailBase = createFakeAdapter({
      list: async () => [
        bundle('builtin', '1.0.0', 'success', '2026-12-15T00:00:00Z'),
        bundle('b1', '1.0.1', 'success', '2026-12-15T10:00:00Z'),
      ],
    });
    const setFail: NativeUpdaterAdapter = {
      ...setFailBase.adapter,
      set: () => {
        throw new Error('set sync failed');
      },
    };
    expect(await new UpdateService({ adapter: setFail }).rollbackPrevious()).toEqual({
      status: 'error',
      reason: 'set-failed',
    });

    const browser = createFakeAdapter({ supported: false });
    expect(await new UpdateService({ adapter: browser.adapter }).rollbackPrevious()).toEqual({
      status: 'unsupported',
    });
  });

  it('rollbackPrevious: после downloadAndApply помнит текущий пакет без current()', async () => {
    const list = [
      bundle('builtin', '1.0.0', 'success', '2026-12-15T00:00:00Z'),
      bundle('b1', '1.0.1', 'success', '2026-12-15T10:00:00Z'),
      bundle('b2', '1.1.0', 'success', '2026-12-15T12:00:00Z'),
    ];
    const { adapter } = createFakeAdapter({
      list: async () => list,
      current: async () => null,
      download: async (_url, version) =>
        bundle('b2', version, 'success', '2026-12-15T12:00:00Z'),
    });
    const service = new UpdateService({ adapter });
    expect((await service.downloadAndApply(makeManifest())).status).toBe('applying');
    const rollback = await service.rollbackPrevious();
    expect(rollback).toEqual({ status: 'applying', bundleId: 'b1', version: '1.0.1' });
  });

  it('O-1: rollbackPrevious не зависает при неразрешающемся set', async () => {
    const list = [
      bundle('builtin', '1.0.0', 'success', '2026-12-15T00:00:00Z'),
      bundle('b1', '1.0.1', 'success', '2026-12-15T10:00:00Z'),
      bundle('b2', '1.1.0', 'success', '2026-12-15T12:00:00Z'),
    ];
    const base = createFakeAdapter({
      list: async () => list,
      current: async () => list[2] ?? null,
    });
    const adapter: NativeUpdaterAdapter = {
      ...base.adapter,
      set: (id) => {
        base.calls.push(`set:${id}`);
        return new Promise<boolean>(() => undefined);
      },
    };
    const service = new UpdateService({ adapter });
    const started = Date.now();
    expect(await service.rollbackPrevious()).toEqual({
      status: 'applying',
      bundleId: 'b1',
      version: '1.0.1',
    });
    expect(Date.now() - started).toBeLessThan(1000);
    expect(base.calls).toContain('set:b1');
  });

  it('resetToBuiltin: успех, ошибка, browser', async () => {
    const ok = createFakeAdapter();
    expect(await new UpdateService({ adapter: ok.adapter }).resetToBuiltin()).toEqual({
      status: 'applying',
    });
    expect(ok.calls).toEqual(['isSupported', 'reset']);

    const failedBase = createFakeAdapter();
    const failed: NativeUpdaterAdapter = {
      ...failedBase.adapter,
      reset: () => {
        throw new Error('reset sync failed');
      },
    };
    expect(await new UpdateService({ adapter: failed }).resetToBuiltin()).toEqual({
      status: 'error',
      reason: 'reset-failed',
    });

    const browser = createFakeAdapter({ supported: false });
    expect(await new UpdateService({ adapter: browser.adapter }).resetToBuiltin()).toEqual({
      status: 'unsupported',
    });
  });

  it('O-1: resetToBuiltin не зависает при неразрешающемся reset', async () => {
    const base = createFakeAdapter();
    const adapter: NativeUpdaterAdapter = {
      ...base.adapter,
      reset: () => {
        base.calls.push('reset');
        return new Promise<boolean>(() => undefined);
      },
    };
    const service = new UpdateService({ adapter });
    const started = Date.now();
    expect(await service.resetToBuiltin()).toEqual({ status: 'applying' });
    expect(Date.now() - started).toBeLessThan(1000);
    expect(base.calls).toEqual(['isSupported', 'reset']);
  });
});

describe('UpdateService.notifyAppReady', () => {
  it('на native вызывается ровно один раз за запуск', async () => {
    const { adapter, calls } = createFakeAdapter();
    const service = new UpdateService({ adapter });
    expect(await service.notifyAppReady()).toBe(true);
    expect(await service.notifyAppReady()).toBe(false);
    expect(calls.filter((call) => call === 'notifyAppReady').length).toBe(1);
  });

  it('в браузере не вызывает плагин и не падает', async () => {
    const { adapter, calls } = createFakeAdapter({ supported: false });
    const service = new UpdateService({ adapter });
    expect(await service.notifyAppReady()).toBe(false);
    expect(calls).toEqual(['isSupported']);
  });

  it('ошибка notifyAppReady/адаптера не выбрасывается', async () => {
    const failing = createFakeAdapter({ notifyThrows: true });
    expect(await new UpdateService({ adapter: failing.adapter }).notifyAppReady()).toBe(false);
    const broken: NativeUpdaterAdapter = {
      ...createFakeAdapter().adapter,
      isSupported: async () => {
        throw new Error('probe failed');
      },
    };
    expect(await new UpdateService({ adapter: broken }).notifyAppReady()).toBe(false);
  });
});
