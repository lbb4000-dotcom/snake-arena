import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  describeUpdateState,
  UpdatesController,
  UpdatesSlot,
} from '../../src/ui/updates';
import type { UpdatesServiceLike } from '../../src/ui/updates';
import type { UpdateManifest } from '../../src/updater/manifest';
import type {
  BundleListResult,
  DownloadApplyResult,
  ResetResult,
  RollbackResult,
  UpdateCheckResult as ServiceCheckResult,
} from '../../src/updater/service';
import type { NativeBundleInfo } from '../../src/updater/native';

type Listener = (event: unknown) => void;

class FakeClassList {
  private readonly names = new Set<string>();

  add(...names: string[]): void {
    for (const name of names) this.names.add(name);
  }

  remove(...names: string[]): void {
    for (const name of names) this.names.delete(name);
  }

  toggle(name: string, force?: boolean): boolean {
    if (force === undefined) {
      if (this.names.has(name)) {
        this.names.delete(name);
        return false;
      }
      this.names.add(name);
      return true;
    }
    if (force) this.names.add(name);
    else this.names.delete(name);
    return force;
  }

  contains(name: string): boolean {
    return this.names.has(name);
  }
}

class FakeElement {
  readonly tagName: string;
  readonly dataset: Record<string, string> = {};
  readonly classList = new FakeClassList();
  readonly attributes = new Map<string, string>();
  readonly style: Record<string, string> = {};
  children: FakeElement[] = [];
  readonly listeners = new Map<string, Set<Listener>>();
  className = '';
  textContent = '';
  hidden = false;
  disabled = false;
  type = '';
  removed = false;

  constructor(tagName: string) {
    this.tagName = tagName;
  }

  append(...nodes: FakeElement[]): void {
    for (const node of nodes) this.children.push(node);
  }

  replaceChildren(...nodes: FakeElement[]): void {
    this.children = [...nodes];
  }

  addEventListener(type: string, listener: Listener): void {
    let set = this.listeners.get(type);
    if (set === undefined) {
      set = new Set<Listener>();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  emit(type: string, event: unknown = {}): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }

  remove(): void {
    this.removed = true;
  }

  asHTMLElement(): HTMLElement {
    return this as unknown as HTMLElement;
  }
}

function findAll(root: FakeElement, className: string): FakeElement[] {
  const result: FakeElement[] = [];
  const visit = (node: FakeElement): void => {
    if (node.className.split(/\s+/).includes(className)) result.push(node);
    for (const child of node.children) visit(child);
  };
  visit(root);
  return result;
}

function findOne(root: FakeElement, className: string): FakeElement {
  const found = findAll(root, className)[0];
  if (found === undefined) throw new Error(`Не найден элемент .${className}`);
  return found;
}

function makeManifest(overrides: Partial<UpdateManifest> = {}): UpdateManifest {
  return {
    version: '1.1.0',
    currentVersion: '1.0.0',
    minNativeVersion: '1.0.0',
    date: '2026-12-15T12:00:00Z',
    changelog: 'Новые бонусы и оптимизация',
    url: 'https://lbb4000-dotcom.github.io/snake-arena/dist.zip',
    ios: '1.0.0',
    android: '1.0.0',
    assets: ['dist.zip'],
    ...overrides,
  };
}

interface FakeServiceState {
  checkResult: ServiceCheckResult;
  downloadResult: DownloadApplyResult;
  downloadProgress: number[];
  downloadDeferred: boolean;
  listResult: BundleListResult;
  rollbackResult: RollbackResult;
  resetResult: ResetResult;
  supported: boolean;
  checkCalls: number;
  checkArgs: string[][];
  downloadCalls: number;
  listCalls: number;
  rollbackCalls: number;
  resetCalls: number;
  emitProgress: { current: ((percent: number) => void) | null };
  finishDownload: { current: (() => void) | null };
}

function createFakeService(overrides: Partial<FakeServiceState> = {}): {
  service: UpdatesServiceLike;
  state: FakeServiceState;
} {
  const state: FakeServiceState = {
    checkResult: { status: 'offline' },
    downloadResult: { status: 'applying', bundleId: 'bundle-1.1.0', version: '1.1.0' },
    downloadProgress: [40],
    downloadDeferred: true,
    listResult: { status: 'unsupported', bundles: [] },
    rollbackResult: { status: 'unsupported' },
    resetResult: { status: 'unsupported' },
    supported: false,
    checkCalls: 0,
    checkArgs: [],
    downloadCalls: 0,
    listCalls: 0,
    rollbackCalls: 0,
    resetCalls: 0,
    emitProgress: { current: null },
    finishDownload: { current: null },
    ...overrides,
  };
  const service: UpdatesServiceLike = {
    check: async (currentVersion, nativeVersion) => {
      state.checkCalls += 1;
      state.checkArgs.push([currentVersion, nativeVersion]);
      return state.checkResult;
    },
    downloadAndApply: async (_manifest, onProgress) => {
      state.downloadCalls += 1;
      state.emitProgress.current = onProgress ?? null;
      for (const percent of state.downloadProgress) onProgress?.(percent);
      if (state.downloadDeferred) {
        await new Promise<void>((resolve) => {
          state.finishDownload.current = resolve;
        });
      }
      return state.downloadResult;
    },
    listBundles: async () => {
      state.listCalls += 1;
      return state.listResult;
    },
    rollbackPrevious: async () => {
      state.rollbackCalls += 1;
      return state.rollbackResult;
    },
    resetToBuiltin: async () => {
      state.resetCalls += 1;
      return state.resetResult;
    },
    isNativeSupported: async () => state.supported,
  };
  return { service, state };
}

function bundle(
  id: string,
  version: string,
  status: string,
  downloaded = '2026-12-15T12:00:00Z',
): NativeBundleInfo {
  return { id, version, status, downloaded, checksum: '' };
}

function setupDom(): void {
  vi.stubGlobal('document', {
    createElement: (tagName: string): FakeElement => new FakeElement(tagName),
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('UpdatesController: проверка и обновление', () => {
  it('check проходит idle → checking → available и передаёт версии', async () => {
    const manifest = makeManifest();
    const { service, state } = createFakeService({
      checkResult: { status: 'available', manifest },
    });
    const controller = new UpdatesController({
      service,
      currentVersion: '1.0.0',
      nativeVersion: '1.0.0',
    });
    const kinds: string[] = [];
    controller.subscribe(() => kinds.push(controller.state.kind));
    expect(controller.state.kind).toBe('idle');
    const result = await controller.check();
    expect(result).toEqual({ status: 'available', manifest });
    expect(kinds).toEqual(['checking', 'available']);
    expect(state.checkArgs).toEqual([['1.0.0', '1.0.0']]);
    expect(controller.snapshot()).toMatchObject({
      kind: 'available',
      version: '1.1.0',
      changelog: manifest.changelog,
    });
  });

  it('параллельная проверка игнорируется, busy-состояния не перезапускают check', async () => {
    const release: { fn: ((value: ServiceCheckResult) => void) | null } = { fn: null };
    const service: UpdatesServiceLike = {
      ...createFakeService().service,
      check: () =>
        new Promise<ServiceCheckResult>((resolve) => {
          release.fn = resolve;
        }),
    };
    const controller = new UpdatesController({ service });
    const first = controller.check();
    expect(controller.state.kind).toBe('checking');
    expect(await controller.check()).toBeNull();
    release.fn?.({ status: 'none' });
    await first;
    expect(controller.state.kind).toBe('none');
  });

  it('маппит none/offline/blocked/invalid в состояния UI', async () => {
    const manifest = makeManifest();
    const { service, state } = createFakeService();
    const controller = new UpdatesController({ service });

    state.checkResult = { status: 'none' };
    await controller.check();
    expect(controller.state).toEqual({ kind: 'none' });

    state.checkResult = { status: 'offline' };
    await controller.check();
    expect(controller.state).toEqual({ kind: 'offline' });

    state.checkResult = { status: 'blocked', manifest };
    await controller.check();
    expect(controller.state).toEqual({ kind: 'blocked', manifest });

    state.checkResult = { status: 'invalid' };
    await controller.check();
    expect(controller.state).toEqual({ kind: 'error', reason: 'invalid-manifest' });
  });

  it('исключение сервиса check превращается в offline', async () => {
    const service: UpdatesServiceLike = {
      ...createFakeService().service,
      check: async () => {
        throw new Error('unexpected');
      },
    };
    const controller = new UpdatesController({ service });
    expect(await controller.check()).toEqual({ status: 'offline' });
    expect(controller.state).toEqual({ kind: 'offline' });
  });

  it('update: available → downloading(percent) → applying с прогрессом', async () => {
    const manifest = makeManifest();
    const { service, state } = createFakeService({
      checkResult: { status: 'available', manifest },
      downloadProgress: [40],
      downloadDeferred: true,
    });
    const controller = new UpdatesController({ service });
    await controller.check();
    const snapshotKinds: number[] = [];
    controller.subscribe(() => {
      const current = controller.state;
      if (current.kind === 'downloading') snapshotKinds.push(current.percent);
    });
    const pending = controller.update();
    expect(controller.state).toEqual({ kind: 'downloading', manifest, percent: 40 });
    expect(snapshotKinds).toEqual([0, 40]);
    state.finishDownload.current?.();
    const result = await pending;
    expect(result).toEqual({ status: 'applying', bundleId: 'bundle-1.1.0', version: '1.1.0' });
    expect(controller.state).toEqual({ kind: 'applying', manifest, percent: 40 });
    expect(state.downloadCalls).toBe(1);
  });

  it('update: 100% переводит в applying; unsupported и error обрабатываются', async () => {
    const manifest = makeManifest();
    const ok = createFakeService({
      checkResult: { status: 'available', manifest },
      downloadProgress: [25, 100],
      downloadDeferred: false,
    });
    const controller = new UpdatesController({ service: ok.service });
    await controller.check();
    expect((await controller.update())?.status).toBe('applying');
    expect(controller.state).toEqual({ kind: 'applying', manifest, percent: 100 });

    const unsupported = createFakeService({
      checkResult: { status: 'available', manifest },
      downloadProgress: [],
      downloadDeferred: false,
      downloadResult: { status: 'unsupported' },
    });
    const browser = new UpdatesController({ service: unsupported.service });
    await browser.check();
    expect(await browser.update()).toEqual({ status: 'unsupported' });
    expect(browser.state).toEqual({ kind: 'unsupported' });
    expect(browser.support).toBe('unsupported');

    const failed = createFakeService({
      checkResult: { status: 'available', manifest },
      downloadProgress: [],
      downloadDeferred: false,
      downloadResult: { status: 'error', reason: 'download-failed' },
    });
    const errorController = new UpdatesController({ service: failed.service });
    await errorController.check();
    expect(await errorController.update()).toEqual({
      status: 'error',
      reason: 'download-failed',
    });
    expect(errorController.state).toEqual({ kind: 'error', reason: 'download-failed' });
  });

  it('update без available — no-op', async () => {
    const { service, state } = createFakeService();
    const controller = new UpdatesController({ service });
    expect(await controller.update()).toBeNull();
    expect(state.downloadCalls).toBe(0);
  });

  it('dismiss скрывает плашку до следующей проверки', async () => {
    const manifest = makeManifest();
    const { service, state } = createFakeService({
      checkResult: { status: 'available', manifest },
    });
    const controller = new UpdatesController({ service });
    await controller.check();
    expect(controller.state.kind).toBe('available');
    expect(controller.dismiss()).toBe(true);
    expect(controller.state.kind).toBe('idle');
    expect(controller.dismiss()).toBe(false);
    const checkResult = await controller.check();
    expect(checkResult?.status).toBe('available');
    expect(controller.state.kind).toBe('available');
    expect(state.checkCalls).toBe(2);
  });
});

describe('UpdatesController: пакеты, откат и сброс', () => {
  it('refreshBundles: ok / unsupported / error', async () => {
    const bundles = [
      bundle('builtin', '1.0.0', 'success'),
      bundle('b1', '1.0.1', 'success'),
      bundle('b2', '1.1.0', 'error'),
    ];
    const ok = createFakeService({ listResult: { status: 'ok', bundles }, supported: true });
    const controller = new UpdatesController({ service: ok.service });
    await controller.refreshBundles();
    expect(controller.support).toBe('supported');
    expect(controller.listStatus).toBe('ok');
    expect(controller.bundles).toEqual(bundles);
    expect(controller.snapshot().bundles).toEqual([
      { id: 'builtin', version: '1.0.0', status: 'success' },
      { id: 'b1', version: '1.0.1', status: 'success' },
      { id: 'b2', version: '1.1.0', status: 'error' },
    ]);

    const unsupported = createFakeService({ supported: false });
    const browser = new UpdatesController({ service: unsupported.service });
    await browser.refreshBundles();
    expect(browser.support).toBe('unsupported');
    expect(browser.listStatus).toBe('unsupported');
    expect(browser.bundles).toEqual([]);

    const failed = createFakeService({
      listResult: { status: 'error', bundles: [], reason: 'list failed' },
      supported: true,
    });
    const errorController = new UpdatesController({ service: failed.service });
    await errorController.refreshBundles();
    expect(errorController.listStatus).toBe('error');
    expect(errorController.listError).toBe('list failed');
    expect(errorController.support).toBe('supported');
  });

  it('rollback: applying/unsupported/error и сообщения действий', async () => {
    const ok = createFakeService({
      rollbackResult: { status: 'applying', bundleId: 'b1', version: '1.0.1' },
      listResult: { status: 'unsupported', bundles: [] },
    });
    const controller = new UpdatesController({ service: ok.service });
    expect(await controller.rollback()).toEqual({
      status: 'applying',
      bundleId: 'b1',
      version: '1.0.1',
    });
    expect(controller.actionMessage).toBe('Откат на версию 1.0.1…');

    const browser = createFakeService({ rollbackResult: { status: 'unsupported' } });
    const browserController = new UpdatesController({ service: browser.service });
    expect(await browserController.rollback()).toEqual({ status: 'unsupported' });
    expect(browserController.support).toBe('unsupported');
    expect(browserController.actionMessage).toBe('Доступно в приложении');

    const failed = createFakeService({
      rollbackResult: { status: 'error', reason: 'no-previous-bundle' },
    });
    const errorController = new UpdatesController({ service: failed.service });
    expect(await errorController.rollback()).toEqual({
      status: 'error',
      reason: 'no-previous-bundle',
    });
    expect(errorController.actionMessage).toBe('Не удалось откатиться: no-previous-bundle');
  });

  it('reset: applying/unsupported/error', async () => {
    const ok = createFakeService({ resetResult: { status: 'applying' } });
    const controller = new UpdatesController({ service: ok.service });
    expect(await controller.reset()).toEqual({ status: 'applying' });
    expect(controller.actionMessage).toBe('Сброс к базовой версии из APK…');

    const browser = createFakeService({ resetResult: { status: 'unsupported' } });
    const browserController = new UpdatesController({ service: browser.service });
    expect(await browserController.reset()).toEqual({ status: 'unsupported' });
    expect(browserController.actionMessage).toBe('Доступно в приложении');

    const failed = createFakeService({ resetResult: { status: 'error', reason: 'reset-failed' } });
    const errorController = new UpdatesController({ service: failed.service });
    expect(await errorController.reset()).toEqual({ status: 'error', reason: 'reset-failed' });
    expect(errorController.actionMessage).toBe('Не удалось сбросить: reset-failed');
  });

  it('исключения сервисов rollback/reset/list не выбрасываются', async () => {
    const base = createFakeService().service;
    const service: UpdatesServiceLike = {
      ...base,
      listBundles: async () => {
        throw new Error('list boom');
      },
      rollbackPrevious: async () => {
        throw new Error('rollback boom');
      },
      resetToBuiltin: async () => {
        throw new Error('reset boom');
      },
    };
    const controller = new UpdatesController({ service });
    await controller.refreshBundles();
    expect(controller.listStatus).toBe('error');
    expect(controller.listError).toBe('list boom');
    expect(await controller.rollback()).toEqual({ status: 'error', reason: 'rollback boom' });
    expect(await controller.reset()).toEqual({ status: 'error', reason: 'reset boom' });
  });
});

describe('UpdatesController: debug-хуки simulate/setStatus', () => {
  it('simulate показывает partial-манифест 1.1.0 без сети', () => {
    const { service, state } = createFakeService();
    const controller = new UpdatesController({ service });
    expect(controller.simulate({ version: '1.1.0', changelog: 'Новый сезон' })).toBe(true);
    expect(controller.state.kind).toBe('available');
    if (controller.state.kind === 'available') {
      expect(controller.state.manifest.version).toBe('1.1.0');
      expect(controller.state.manifest.changelog).toBe('Новый сезон');
      expect(controller.state.manifest.url).toContain('dist.zip');
    }
    expect(state.checkCalls).toBe(0);
    expect(controller.simulate({ version: 'плохо' })).toBe(false);
    expect(controller.simulate()).toBe(true);
    expect(controller.snapshot().version).toBe('1.1.0');
  });

  it('setStatus поддерживает основные состояния', () => {
    const { service } = createFakeService();
    const controller = new UpdatesController({ service });
    expect(controller.setStatus('none')).toBe(true);
    expect(controller.state).toEqual({ kind: 'none' });
    expect(controller.setStatus('offline')).toBe(true);
    expect(controller.state).toEqual({ kind: 'offline' });
    expect(controller.setStatus('blocked', { version: '1.2.0', minNativeVersion: '2.0.0' })).toBe(true);
    expect(controller.state.kind).toBe('blocked');
    expect(controller.setStatus('error', 'сбой сети')).toBe(true);
    expect(controller.state).toEqual({ kind: 'error', reason: 'сбой сети' });
    expect(controller.setStatus('unsupported')).toBe(true);
    expect(controller.state).toEqual({ kind: 'unsupported' });
    expect(controller.support).toBe('unsupported');
    expect(controller.setStatus('available', { version: '1.3.0' })).toBe(true);
    expect(controller.state.kind).toBe('available');
    expect(controller.setStatus('downloading', { version: '1.4.0', percent: 42 })).toBe(true);
    expect(controller.state.kind).toBe('downloading');
    if (controller.state.kind === 'downloading') expect(controller.state.percent).toBe(42);
    expect(controller.setStatus('applying', { version: '1.4.0' })).toBe(true);
    expect(controller.state.kind).toBe('applying');
    expect(controller.setStatus('idle')).toBe(true);
    expect(controller.state.kind).toBe('idle');
    expect(controller.setStatus('unknown')).toBe(false);
  });
});

describe('UpdatesSlot: меню и настройки', () => {
  it('меню: статус, версия, плашка available, кнопки Обновить/Позже', () => {
    setupDom();
    const { service, state } = createFakeService({ downloadProgress: [40], downloadDeferred: true });
    const controller = new UpdatesController({ service, currentVersion: '1.0.0' });
    const slot = new UpdatesSlot({ controller, variant: 'menu' });
    const root = slot.element as unknown as FakeElement;
    const status = findOne(root, 'updates-slot-status');
    const version = findOne(root, 'updates-slot-version');
    const banner = findOne(root, 'updates-banner');
    const bannerText = findOne(root, 'updates-banner-text');
    const updateButton = findOne(root, 'updates-update-button');
    const laterButton = findOne(root, 'updates-later-button');
    const checkButton = findOne(root, 'updates-slot-button');

    expect(version.textContent).toBe('Версия 1.0.0');
    expect(checkButton.textContent).toBe('Проверить обновления');
    expect(status.textContent).toBe('Обновления не проверялись');
    expect(banner.hidden).toBe(true);
    expect(updateButton.hidden).toBe(true);
    expect(laterButton.hidden).toBe(true);

    controller.simulate({ version: '1.1.0', changelog: 'Новые бонусы' });
    expect(status.textContent).toBe('Доступна версия 1.1.0 — Новые бонусы');
    expect(banner.hidden).toBe(false);
    expect(bannerText.textContent).toBe('Доступна версия 1.1.0 — Новые бонусы');
    expect(updateButton.hidden).toBe(false);
    expect(updateButton.disabled).toBe(false);
    expect(updateButton.textContent).toBe('Обновить');
    expect(laterButton.hidden).toBe(false);
    expect(laterButton.textContent).toBe('Позже');

    laterButton.emit('click');
    expect(controller.state.kind).toBe('idle');
    expect(banner.hidden).toBe(true);
    expect(status.textContent).toBe('Обновления не проверялись');

    controller.simulate({ version: '1.1.0', changelog: 'Новые бонусы' });
    updateButton.emit('click');
    expect(state.downloadCalls).toBe(1);
    expect(controller.state.kind).toBe('downloading');
    expect(status.textContent).toBe('Скачивание обновления… 40%');
    expect(findOne(root, 'updates-progress').hidden).toBe(false);
    expect(findOne(root, 'updates-progress-fill').style.width).toBe('40%');
    expect(findOne(root, 'updates-progress-label').textContent).toBe('40%');
    expect(updateButton.hidden).toBe(true);
    expect(checkButton.disabled).toBe(true);
    state.finishDownload.current?.();
    slot.destroy();
    expect(root.removed).toBe(true);
  });

  it('меню: ошибка обновления и клик «Проверить обновления»', async () => {
    setupDom();
    const { service, state } = createFakeService({
      checkResult: { status: 'offline' },
      downloadResult: { status: 'error', reason: 'download-failed' },
      downloadProgress: [],
      downloadDeferred: false,
    });
    const controller = new UpdatesController({ service });
    const slot = new UpdatesSlot({ controller, variant: 'menu' });
    const root = slot.element as unknown as FakeElement;
    const status = findOne(root, 'updates-slot-status');
    const checkButton = findOne(root, 'updates-slot-button');
    checkButton.emit('click');
    await Promise.resolve();
    await Promise.resolve();
    expect(state.checkCalls).toBe(1);
    expect(status.textContent).toBe('Нет сети — обновления недоступны');

    controller.simulate({ version: '1.2.0', changelog: 'Сезон' });
    findOne(root, 'updates-update-button').emit('click');
    await Promise.resolve();
    await Promise.resolve();
    expect(status.textContent).toBe('Не удалось обновить: download-failed');
    expect(findOne(root, 'updates-banner').hidden).toBe(true);
    expect(checkButton.disabled).toBe(false);
    slot.destroy();
  });

  it('настройки: раздел «Обновления / Версия», браузерная пометка и disabled-кнопки', async () => {
    setupDom();
    const { service, state } = createFakeService({
      listResult: { status: 'unsupported', bundles: [] },
      supported: false,
    });
    const controller = new UpdatesController({ service });
    const slot = new UpdatesSlot({ controller, variant: 'settings' });
    const root = slot.element as unknown as FakeElement;
    expect(findOne(root, 'updates-slot-version').textContent).toBe('Версия 1.1.0');
    expect(findAll(root, 'updates-native-note').length).toBe(1);
    const note = findOne(root, 'updates-native-note');
    expect(note.textContent).toBe('Доступно в приложении');
    expect(note.hidden).toBe(true);

    slot.refresh();
    await Promise.resolve();
    await Promise.resolve();
    expect(state.listCalls).toBe(1);
    expect(controller.support).toBe('unsupported');
    expect(note.hidden).toBe(false);
    const rollback = findOne(root, 'updates-rollback-button');
    const reset = findOne(root, 'updates-reset-button');
    expect(rollback.textContent).toBe('Откатиться на предыдущую версию');
    expect(reset.textContent).toBe('Сбросить к базовой версии из APK');
    expect(rollback.disabled).toBe(true);
    expect(reset.disabled).toBe(true);
    expect(findOne(root, 'updates-bundles-empty').textContent).toBe(
      'Список пакетов доступен в приложении',
    );
    slot.destroy();
  });

  it('настройки: список пакетов, откат и сброс на native-адаптере', async () => {
    setupDom();
    const bundles = [
      bundle('builtin', '1.0.0', 'success'),
      bundle('b1', '1.0.1', 'success'),
    ];
    const { service, state } = createFakeService({
      listResult: { status: 'ok', bundles },
      rollbackResult: { status: 'applying', bundleId: 'builtin', version: '1.0.0' },
      resetResult: { status: 'applying' },
      supported: true,
    });
    const controller = new UpdatesController({ service });
    const slot = new UpdatesSlot({ controller, variant: 'settings' });
    const root = slot.element as unknown as FakeElement;
    slot.refresh();
    await Promise.resolve();
    await Promise.resolve();
    expect(controller.support).toBe('supported');
    expect(findOne(root, 'updates-native-note').hidden).toBe(true);
    const items = findAll(root, 'updates-bundle');
    expect(items.length).toBe(2);
    expect(findAll(root, 'updates-bundle-version').map((node) => node.textContent)).toEqual([
      '1.0.0',
      '1.0.1',
    ]);
    expect(findAll(root, 'updates-bundle-status').map((node) => node.textContent)).toEqual([
      'success · базовая',
      'success',
    ]);
    const rollback = findOne(root, 'updates-rollback-button');
    const reset = findOne(root, 'updates-reset-button');
    expect(rollback.disabled).toBe(false);
    expect(reset.disabled).toBe(false);
    rollback.emit('click');
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(state.rollbackCalls).toBe(1);
    expect(findOne(root, 'updates-action-status').textContent).toBe(
      'Откат на версию 1.0.0…',
    );
    reset.emit('click');
    await Promise.resolve();
    await Promise.resolve();
    expect(state.resetCalls).toBe(1);
    expect(findOne(root, 'updates-action-status').textContent).toBe(
      'Сброс к базовой версии из APK…',
    );
    slot.destroy();
  });

  it('destroy отписывает слот от контроллера', () => {
    setupDom();
    const { service } = createFakeService();
    const controller = new UpdatesController({ service });
    const slot = new UpdatesSlot({ controller, variant: 'menu' });
    const root = slot.element as unknown as FakeElement;
    const status = findOne(root, 'updates-slot-status');
    slot.destroy();
    controller.simulate({ version: '2.0.0', changelog: 'x' });
    expect(status.textContent).toBe('Обновления не проверялись');
  });

  it('describeUpdateState описывает все состояния', () => {
    const manifest = makeManifest();
    expect(describeUpdateState({ kind: 'idle' })).toContain('не проверялись');
    expect(describeUpdateState({ kind: 'checking' })).toContain('Проверка');
    expect(describeUpdateState({ kind: 'none' })).toContain('Обновлений нет');
    expect(describeUpdateState({ kind: 'offline' })).toContain('Нет сети');
    expect(describeUpdateState({ kind: 'available', manifest })).toBe(
      'Доступна версия 1.1.0 — Новые бонусы и оптимизация',
    );
    expect(describeUpdateState({ kind: 'downloading', manifest, percent: 42 })).toContain(
      '42%',
    );
    expect(describeUpdateState({ kind: 'applying', manifest, percent: 100 })).toContain(
      'Применение',
    );
    expect(describeUpdateState({ kind: 'error', reason: 'invalid-manifest' })).toBe(
      'Манифест обновления повреждён',
    );
    expect(describeUpdateState({ kind: 'error', reason: 'x' })).toBe('Не удалось обновить: x');
    expect(describeUpdateState({ kind: 'blocked', manifest })).toContain('1.0.0');
    expect(describeUpdateState({ kind: 'unsupported' })).toBe('Доступно в приложении');
  });
});
