/**
 * UI обновлений этапа 6Б: контроллер (машина состояний + UpdateService) и
 * DOM-слот для меню и настроек. В меню — тихая проверка, плашка
 * «Доступна версия X.Y.Z — changelog» с «Обновить»/«Позже» и прогрессом;
 * в настройках — «Обновления / Версия», ручная проверка, список сохранённых
 * пакетов, откат на предыдущую версию и сброс к базовой версии APK.
 * В браузере/без нативного updater — пометка «Доступно в приложении»,
 * действия не бросают исключений. Сетевых запросов здесь нет: только
 * манифест через UpdateService.check с таймаутом 3.5 с.
 */
import { APP_VERSION, UPDATES_PLACEHOLDER_STATUS } from '../version';
import { DIST_ZIP_URL } from '../updater/config';
import { parseUpdateManifest } from '../updater/manifest';
import type { UpdateManifest } from '../updater/manifest';
import { UpdateUiMachine } from '../updater/state';
import type { UpdateUiState } from '../updater/state';
import type { NativeBundleInfo } from '../updater/native';
import type {
  BundleListResult,
  DownloadApplyResult,
  ResetResult,
  RollbackResult,
  UpdateCheckResult as ServiceCheckResult,
} from '../updater/service';

export { APP_VERSION, UPDATES_PLACEHOLDER_STATUS } from '../version';

/** Совместимость с этапом 5Б: короткий результат хука проверки. */
export interface UpdateCheckResult {
  status: 'none' | 'available' | 'later' | 'error';
  message: string;
}

export type UpdateCheckHook = () => UpdateCheckResult | null | void;

/** Чистое приведение ответа хука к строке статуса (этап 5Б). */
export function updateStatusText(result: UpdateCheckResult | null | undefined): string {
  if (result === null || result === undefined) return UPDATES_PLACEHOLDER_STATUS;
  if (typeof result.message === 'string' && result.message.trim() !== '') return result.message;
  return UPDATES_PLACEHOLDER_STATUS;
}

/** Минимальный контракт сервиса для контроллера (удобно подменять в тестах). */
export interface UpdatesServiceLike {
  check(currentVersion: string, nativeVersion: string): Promise<ServiceCheckResult>;
  downloadAndApply(
    manifest: UpdateManifest,
    onProgress?: (percent: number) => void,
  ): Promise<DownloadApplyResult>;
  listBundles(): Promise<BundleListResult>;
  rollbackPrevious(): Promise<RollbackResult>;
  resetToBuiltin(): Promise<ResetResult>;
  isNativeSupported?(): Promise<boolean>;
}

export type NativeSupport = 'unknown' | 'supported' | 'unsupported';

export interface UpdatesControllerOptions {
  readonly service: UpdatesServiceLike;
  readonly currentVersion?: string;
  readonly nativeVersion?: string;
}

export interface UpdatesDebugSnapshot {
  kind: UpdateUiState['kind'];
  percent: number;
  version: string | null;
  changelog: string | null;
  reason: string | null;
  support: NativeSupport;
  listStatus: string;
  bundles: { id: string; version: string; status: string }[];
  actionMessage: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function resolveSimulatedManifest(input: unknown, currentVersion: string): UpdateManifest | null {
  const parsed = parseUpdateManifest(input);
  if (parsed !== null) return parsed;
  const record: Record<string, unknown> = isRecord(input) ? input : {};
  const version = typeof record.version === 'string' ? record.version : '1.1.0';
  const current =
    typeof record.currentVersion === 'string' ? record.currentVersion : currentVersion;
  const minNative =
    typeof record.minNativeVersion === 'string' ? record.minNativeVersion : currentVersion;
  const date = typeof record.date === 'string' ? record.date : '2026-12-15T00:00:00Z';
  const changelog =
    typeof record.changelog === 'string' ? record.changelog : 'Улучшения и исправления';
  const url = typeof record.url === 'string' ? record.url : DIST_ZIP_URL;
  const ios = typeof record.ios === 'string' ? record.ios : currentVersion;
  const android = typeof record.android === 'string' ? record.android : currentVersion;
  const assets = record.assets === undefined ? ['dist.zip'] : record.assets;
  return parseUpdateManifest({
    version,
    currentVersion: current,
    minNativeVersion: minNative,
    date,
    changelog,
    url,
    ios,
    android,
    assets,
  });
}

function errorText(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) return error.message;
  return 'unknown-error';
}

/** Контроллер обновлений: единое состояние для меню и настроек. */
export class UpdatesController {
  readonly machine = new UpdateUiMachine();
  readonly currentVersion: string;
  readonly nativeVersion: string;
  private readonly service: UpdatesServiceLike;
  private readonly listeners = new Set<() => void>();
  private bundlesValue: NativeBundleInfo[] = [];
  private supportValue: NativeSupport = 'unknown';
  private listStatusValue: 'idle' | 'loading' | 'ok' | 'error' | 'unsupported' = 'idle';
  private listErrorValue: string | null = null;
  private actionValue: string | null = null;

  constructor(options: UpdatesControllerOptions) {
    this.service = options.service;
    this.currentVersion = options.currentVersion ?? APP_VERSION;
    this.nativeVersion = options.nativeVersion ?? APP_VERSION;
  }

  get state(): UpdateUiState {
    return this.machine.current;
  }

  get bundles(): readonly NativeBundleInfo[] {
    return this.bundlesValue;
  }

  get support(): NativeSupport {
    return this.supportValue;
  }

  get listStatus(): 'idle' | 'loading' | 'ok' | 'error' | 'unsupported' {
    return this.listStatusValue;
  }

  get listError(): string | null {
    return this.listErrorValue;
  }

  get actionMessage(): string | null {
    return this.actionValue;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch {
        // ошибка подписчика не должна ломать контроллер
      }
    }
  }

  /** Тихая/ручная проверка манифеста; параллельные вызовы игнорируются. */
  async check(): Promise<ServiceCheckResult | null> {
    if (!this.machine.startCheck()) return null;
    this.actionValue = null;
    this.emit();
    let result: ServiceCheckResult;
    try {
      result = await this.service.check(this.currentVersion, this.nativeVersion);
    } catch {
      result = { status: 'offline' };
    }
    this.machine.applyCheckResult(result);
    this.emit();
    return result;
  }

  /** Скачивание и применение доступного манифеста с прогрессом. */
  async update(): Promise<DownloadApplyResult | null> {
    const state = this.machine.current;
    if (state.kind !== 'available') return null;
    const manifest = state.manifest;
    if (!this.machine.startDownload(manifest)) return null;
    this.actionValue = null;
    this.emit();
    let result: DownloadApplyResult;
    try {
      result = await this.service.downloadAndApply(manifest, (percent) => {
        if (this.machine.current.kind !== 'downloading') return;
        if (percent >= 100) {
          if (this.machine.setProgress(100)) this.emit();
          if (this.machine.setApplying()) this.emit();
        } else if (this.machine.setProgress(percent)) {
          this.emit();
        }
      });
    } catch (error) {
      result = { status: 'error', reason: errorText(error) };
    }
    if (result.status === 'ok') {
      if (this.machine.setApplying()) this.emit();
    } else if (result.status === 'unsupported') {
      this.machine.setUnsupported();
      this.supportValue = 'unsupported';
      this.listStatusValue = 'unsupported';
      this.emit();
    } else {
      this.machine.setError(result.reason);
      this.emit();
    }
    return result;
  }

  /** «Позже»: скрыть плашку до следующей проверки/сессии. */
  dismiss(): boolean {
    const ok = this.machine.dismissAvailable();
    if (ok) this.emit();
    return ok;
  }

  /** Обновляет список сохранённых пакетов (list()); в браузере — unsupported. */
  async refreshBundles(): Promise<void> {
    this.listStatusValue = 'loading';
    this.listErrorValue = null;
    this.emit();
    let result: BundleListResult;
    try {
      result = await this.service.listBundles();
    } catch (error) {
      result = { status: 'error', bundles: [], reason: errorText(error) };
    }
    if (result.status === 'unsupported') {
      this.supportValue = 'unsupported';
      this.bundlesValue = [];
      this.listStatusValue = 'unsupported';
      this.listErrorValue = null;
    } else if (result.status === 'ok') {
      this.supportValue = 'supported';
      this.bundlesValue = [...result.bundles];
      this.listStatusValue = 'ok';
      this.listErrorValue = null;
    } else {
      this.bundlesValue = [];
      this.listStatusValue = 'error';
      this.listErrorValue = result.reason;
      if (typeof this.service.isNativeSupported === 'function') {
        try {
          this.supportValue = (await this.service.isNativeSupported())
            ? 'supported'
            : 'unsupported';
        } catch {
          // оставляем прежний support
        }
      }
    }
    this.emit();
  }

  async rollback(): Promise<RollbackResult> {
    let result: RollbackResult;
    try {
      result = await this.service.rollbackPrevious();
    } catch (error) {
      result = { status: 'error', reason: errorText(error) };
    }
    if (result.status === 'ok') {
      this.actionValue = `Откат на версию ${result.version}…`;
    } else if (result.status === 'unsupported') {
      this.supportValue = 'unsupported';
      this.listStatusValue = 'unsupported';
      this.bundlesValue = [];
      this.actionValue = 'Доступно в приложении';
    } else {
      this.actionValue = `Не удалось откатиться: ${result.reason}`;
    }
    this.emit();
    if (result.status === 'ok') await this.refreshBundles();
    return result;
  }

  async reset(): Promise<ResetResult> {
    let result: ResetResult;
    try {
      result = await this.service.resetToBuiltin();
    } catch (error) {
      result = { status: 'error', reason: errorText(error) };
    }
    if (result.status === 'ok') {
      this.actionValue = 'Сброс к базовой версии из APK…';
    } else if (result.status === 'unsupported') {
      this.supportValue = 'unsupported';
      this.listStatusValue = 'unsupported';
      this.bundlesValue = [];
      this.actionValue = 'Доступно в приложении';
    } else {
      this.actionValue = `Не удалось сбросить: ${result.reason}`;
    }
    this.emit();
    return result;
  }

  /** E2E-хук: показать плашку available без сети (манифест можно частичный). */
  simulate(input?: unknown): boolean {
    const manifest = resolveSimulatedManifest(input, this.currentVersion);
    if (manifest === null) return false;
    this.machine.simulate(manifest);
    this.actionValue = null;
    this.emit();
    return true;
  }

  /** E2E-хук: принудительно выставить состояние UI без сети. */
  setStatus(kind: string, payload?: unknown): boolean {
    switch (kind) {
      case 'idle':
        this.machine.reset();
        this.actionValue = null;
        break;
      case 'checking':
        if (!this.machine.startCheck()) return false;
        break;
      case 'none':
        this.machine.applyCheckResult({ status: 'none' });
        break;
      case 'offline':
        this.machine.applyCheckResult({ status: 'offline' });
        break;
      case 'invalid':
        this.machine.applyCheckResult({ status: 'invalid' });
        break;
      case 'blocked': {
        const manifest = resolveSimulatedManifest(payload, this.currentVersion);
        if (manifest === null) return false;
        this.machine.applyCheckResult({ status: 'blocked', manifest });
        break;
      }
      case 'available':
        return this.simulate(payload);
      case 'downloading': {
        const manifest = resolveSimulatedManifest(payload, this.currentVersion);
        if (manifest === null) return false;
        this.machine.simulate(manifest);
        if (!this.machine.startDownload(manifest)) return false;
        const record = isRecord(payload) ? payload : {};
        const percent = typeof record.percent === 'number' ? record.percent : 0;
        this.machine.setProgress(percent);
        break;
      }
      case 'applying': {
        const manifest = resolveSimulatedManifest(payload, this.currentVersion);
        if (manifest === null) return false;
        this.machine.simulate(manifest);
        if (!this.machine.startDownload(manifest)) return false;
        this.machine.setProgress(100);
        this.machine.setApplying();
        break;
      }
      case 'unsupported':
        this.machine.setUnsupported();
        this.supportValue = 'unsupported';
        this.listStatusValue = 'unsupported';
        this.bundlesValue = [];
        break;
      case 'error':
        this.machine.setError(typeof payload === 'string' ? payload : 'simulated-error');
        break;
      default:
        return false;
    }
    this.emit();
    return true;
  }

  snapshot(): UpdatesDebugSnapshot {
    const state = this.machine.current;
    let percent = 0;
    let version: string | null = null;
    let changelog: string | null = null;
    let reason: string | null = null;
    switch (state.kind) {
      case 'downloading':
        percent = state.percent;
        version = state.manifest.version;
        changelog = state.manifest.changelog;
        break;
      case 'applying':
        percent = state.percent;
        version = state.manifest.version;
        changelog = state.manifest.changelog;
        break;
      case 'available':
      case 'blocked':
        version = state.manifest.version;
        changelog = state.manifest.changelog;
        break;
      case 'error':
        reason = state.reason;
        break;
      default:
        break;
    }
    return {
      kind: state.kind,
      percent,
      version,
      changelog,
      reason,
      support: this.supportValue,
      listStatus: this.listStatusValue,
      bundles: this.bundlesValue.map((bundle) => ({
        id: bundle.id,
        version: bundle.version,
        status: bundle.status,
      })),
      actionMessage: this.actionValue,
    };
  }
}

/** Человекочитаемый статус состояния для UI (тихий, без технических стеков). */
export function describeUpdateState(state: UpdateUiState): string {
  switch (state.kind) {
    case 'idle':
      return 'Обновления не проверялись';
    case 'checking':
      return 'Проверка обновлений…';
    case 'none':
      return 'Обновлений нет — установлена последняя версия';
    case 'offline':
      return 'Нет сети — обновления недоступны';
    case 'available':
      return `Доступна версия ${state.manifest.version} — ${state.manifest.changelog}`;
    case 'downloading':
      return `Скачивание обновления… ${state.percent}%`;
    case 'applying':
      return `Применение обновления ${state.manifest.version}…`;
    case 'error':
      return state.reason === 'invalid-manifest'
        ? 'Манифест обновления повреждён'
        : `Не удалось обновить: ${state.reason}`;
    case 'blocked':
      return `Требуется версия приложения ${state.manifest.minNativeVersion} или новее`;
    case 'unsupported':
      return 'Доступно в приложении';
  }
}

export type UpdatesSlotVariant = 'menu' | 'settings';

export interface UpdatesSlotOptions {
  controller: UpdatesController;
  variant?: UpdatesSlotVariant;
  version?: string;
  onUiClick?: () => void;
}

function makeElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== undefined) node.className = className;
  return node;
}

/** DOM-слот OTA: вариант `menu` (плашка) или `settings` (версия/пакеты/откат). */
export class UpdatesSlot {
  readonly element: HTMLDivElement;
  private readonly controller: UpdatesController;
  private readonly variant: UpdatesSlotVariant;
  private readonly onUiClick: (() => void) | null;
  private readonly statusLabel: HTMLSpanElement;
  private readonly checkButton: HTMLButtonElement;
  private readonly banner: HTMLDivElement;
  private readonly bannerText: HTMLSpanElement;
  private readonly progress: HTMLDivElement;
  private readonly progressFill: HTMLElement;
  private readonly progressLabel: HTMLSpanElement;
  private readonly updateButton: HTMLButtonElement;
  private readonly laterButton: HTMLButtonElement;
  private readonly note: HTMLDivElement | null = null;
  private readonly bundlesList: HTMLDivElement | null = null;
  private readonly rollbackButton: HTMLButtonElement | null = null;
  private readonly resetButton: HTMLButtonElement | null = null;
  private readonly actionStatus: HTMLSpanElement | null = null;
  private readonly unsubscribe: () => void;
  private statusValue = '';

  constructor(options: UpdatesSlotOptions) {
    this.controller = options.controller;
    this.variant = options.variant ?? 'menu';
    this.onUiClick = options.onUiClick ?? null;
    const versionText = options.version ?? this.controller.currentVersion;

    const root = makeElement('div', `updates-slot updates-slot-${this.variant}`);
    root.dataset.updatesVariant = this.variant;

    const info = makeElement('div', 'updates-slot-info');
    const title = makeElement('strong');
    title.textContent = this.variant === 'settings' ? 'Версия приложения' : 'Обновления';
    const version = makeElement('span', 'updates-slot-version');
    version.textContent = `Версия ${versionText}`;
    info.append(title, version);

    const status = makeElement('span', 'updates-slot-status');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');

    const banner = makeElement('div', 'updates-banner');
    banner.hidden = true;
    const bannerText = makeElement('span', 'updates-banner-text');
    const progress = makeElement('div', 'updates-progress');
    progress.setAttribute('role', 'progressbar');
    progress.setAttribute('aria-valuemin', '0');
    progress.setAttribute('aria-valuemax', '100');
    progress.setAttribute('aria-valuenow', '0');
    progress.hidden = true;
    const progressFill = makeElement('i', 'updates-progress-fill');
    progressFill.style.width = '0%';
    const progressLabel = makeElement('span', 'updates-progress-label');
    progressLabel.textContent = '0%';
    progress.append(progressFill, progressLabel);

    const actions = makeElement('div', 'updates-actions');
    const updateButton = makeElement('button', 'updates-action-button updates-update-button');
    updateButton.type = 'button';
    updateButton.dataset.updatesAction = 'update';
    updateButton.textContent = 'Обновить';
    updateButton.addEventListener('click', this.onUpdateClick);
    const laterButton = makeElement('button', 'updates-action-button updates-later-button');
    laterButton.type = 'button';
    laterButton.dataset.updatesAction = 'later';
    laterButton.textContent = 'Позже';
    laterButton.addEventListener('click', this.onLaterClick);
    actions.append(updateButton, laterButton);
    banner.append(bannerText, progress, actions);

    const button = makeElement('button', 'updates-slot-button');
    button.type = 'button';
    button.textContent = 'Проверить обновления';
    button.addEventListener('click', this.onCheckClick);

    root.append(info, status, banner, button);

    if (this.variant === 'settings') {
      const note = makeElement('div', 'updates-native-note');
      note.textContent = 'Доступно в приложении';
      note.hidden = true;
      const bundlesTitle = makeElement('strong', 'updates-bundles-title');
      bundlesTitle.textContent = 'Сохранённые пакеты';
      const bundlesList = makeElement('div', 'updates-bundles');
      const rollback = makeElement('button', 'updates-action-button updates-rollback-button');
      rollback.type = 'button';
      rollback.dataset.updatesAction = 'rollback';
      rollback.textContent = 'Откатиться на предыдущую версию';
      rollback.disabled = true;
      rollback.addEventListener('click', this.onRollbackClick);
      const reset = makeElement('button', 'updates-action-button updates-reset-button');
      reset.type = 'button';
      reset.dataset.updatesAction = 'reset';
      reset.textContent = 'Сбросить к базовой версии из APK';
      reset.disabled = true;
      reset.addEventListener('click', this.onResetClick);
      const actionStatus = makeElement('span', 'updates-action-status');
      actionStatus.setAttribute('role', 'status');
      actionStatus.hidden = true;
      root.append(note, bundlesTitle, bundlesList, rollback, reset, actionStatus);
      this.note = note;
      this.bundlesList = bundlesList;
      this.rollbackButton = rollback;
      this.resetButton = reset;
      this.actionStatus = actionStatus;
    }

    this.element = root;
    this.statusLabel = status;
    this.checkButton = button;
    this.banner = banner;
    this.bannerText = bannerText;
    this.progress = progress;
    this.progressFill = progressFill;
    this.progressLabel = progressLabel;
    this.updateButton = updateButton;
    this.laterButton = laterButton;

    this.unsubscribe = this.controller.subscribe(() => {
      this.sync();
    });
    this.sync();
  }

  get status(): string {
    return this.statusValue;
  }

  setStatus(text: string): void {
    this.statusValue = text;
    this.statusLabel.textContent = text;
  }

  /** Принудительно перерисовать слот из текущего состояния контроллера. */
  sync(): void {
    const state = this.controller.state;
    const text = describeUpdateState(state);
    this.setStatus(text);
    const available = state.kind === 'available';
    const downloading = state.kind === 'downloading';
    const applying = state.kind === 'applying';

    this.banner.hidden = !(available || downloading || applying);
    if (available) {
      this.bannerText.textContent = text;
    } else if (downloading) {
      this.bannerText.textContent = `Скачивание версии ${state.manifest.version}… ${state.percent}%`;
    } else if (applying) {
      this.bannerText.textContent = `Применение версии ${state.manifest.version}…`;
    } else {
      this.bannerText.textContent = '';
    }
    const percent = downloading || applying ? state.percent : 0;
    this.progress.hidden = !(downloading || applying);
    this.progress.setAttribute('aria-valuenow', String(percent));
    this.progressFill.style.width = `${percent}%`;
    this.progressLabel.textContent = `${percent}%`;
    this.updateButton.hidden = !available;
    this.updateButton.disabled = !available;
    this.laterButton.hidden = !available;
    this.laterButton.disabled = !available;
    this.checkButton.disabled =
      state.kind === 'checking' || downloading || applying;

    if (this.variant === 'settings') {
      const unsupported = this.controller.support === 'unsupported';
      if (this.note !== null) this.note.hidden = !unsupported;
      if (this.rollbackButton !== null) {
        this.rollbackButton.disabled =
          unsupported || this.controller.listStatus === 'loading';
      }
      if (this.resetButton !== null) this.resetButton.disabled = unsupported;
      if (this.actionStatus !== null) {
        const message = this.controller.actionMessage;
        this.actionStatus.hidden = message === null;
        this.actionStatus.textContent = message ?? '';
      }
      if (this.bundlesList !== null) this.renderBundles(unsupported);
    }
  }

  /** Запросить список сохранённых пакетов (вызывается при открытии настроек). */
  refresh(): void {
    void this.controller.refreshBundles().catch(() => undefined);
  }

  private renderBundles(unsupported: boolean): void {
    const list = this.bundlesList;
    if (list === null) return;
    const nodes: HTMLElement[] = [];
    if (unsupported) {
      nodes.push(this.makeBundlesEmpty('Список пакетов доступен в приложении'));
    } else if (this.controller.listStatus === 'loading') {
      nodes.push(this.makeBundlesEmpty('Загрузка списка пакетов…'));
    } else if (this.controller.listStatus === 'error') {
      nodes.push(
        this.makeBundlesEmpty(
          `Не удалось получить список: ${this.controller.listError ?? 'ошибка'}`,
        ),
      );
    } else if (this.controller.bundles.length === 0) {
      nodes.push(this.makeBundlesEmpty('Сохранённых пакетов нет'));
    } else {
      for (const bundle of this.controller.bundles) {
        const item = makeElement('div', 'updates-bundle');
        item.dataset.bundleId = bundle.id;
        item.dataset.bundleStatus = bundle.status;
        const version = makeElement('span', 'updates-bundle-version');
        version.textContent = bundle.version.length > 0 ? bundle.version : bundle.id;
        const status = makeElement('span', 'updates-bundle-status');
        status.textContent = `${bundle.status.length > 0 ? bundle.status : 'unknown'}${bundle.id === 'builtin' ? ' · базовая' : ''}`;
        item.append(version, status);
        nodes.push(item);
      }
    }
    list.replaceChildren(...nodes);
  }

  private makeBundlesEmpty(text: string): HTMLSpanElement {
    const empty = makeElement('span', 'updates-bundles-empty');
    empty.textContent = text;
    return empty;
  }

  destroy(): void {
    this.unsubscribe();
    this.checkButton.removeEventListener('click', this.onCheckClick);
    this.updateButton.removeEventListener('click', this.onUpdateClick);
    this.laterButton.removeEventListener('click', this.onLaterClick);
    if (this.rollbackButton !== null) {
      this.rollbackButton.removeEventListener('click', this.onRollbackClick);
    }
    if (this.resetButton !== null) {
      this.resetButton.removeEventListener('click', this.onResetClick);
    }
    this.element.remove();
  }

  private click(): void {
    if (this.onUiClick !== null) {
      try {
        this.onUiClick();
      } catch {
        // звук UI не критичен
      }
    }
  }

  private readonly onCheckClick = (): void => {
    this.click();
    void this.controller.check().catch(() => undefined);
  };

  private readonly onUpdateClick = (): void => {
    this.click();
    void this.controller.update().catch(() => undefined);
  };

  private readonly onLaterClick = (): void => {
    this.click();
    this.controller.dismiss();
  };

  private readonly onRollbackClick = (): void => {
    this.click();
    void this.controller.rollback().catch(() => undefined);
  };

  private readonly onResetClick = (): void => {
    this.click();
    void this.controller.reset().catch(() => undefined);
  };
}
