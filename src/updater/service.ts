/**
 * OTA-сервис этапа 6Б: проверка манифеста (fetch с таймаутом 3.5 с),
 * скачивание и применение на нативном адаптере, список пакетов, ручной
 * откат и сброс к базовой версии APK. Любая сетевая/нативная ошибка
 * превращается в тихий результат статуса, исключения наружу не выходят и
 * unhandled rejection не создаётся. В браузере нативные операции дают
 * `{status:'unsupported'}`.
 */
import { MANIFEST_TIMEOUT_MS, MANIFEST_URL } from './config';
import { compareSemver, isNewer } from './semver';
import { parseUpdateManifest } from './manifest';
import type { UpdateManifest } from './manifest';
import { capacitorUpdaterAdapter, resolveNativeVersion } from './native';
import type { NativeBundleInfo, NativeUpdaterAdapter } from './native';

export type UpdateCheckResult =
  | { readonly status: 'offline' }
  | { readonly status: 'invalid' }
  | { readonly status: 'none' }
  | { readonly status: 'blocked'; readonly manifest: UpdateManifest }
  | { readonly status: 'available'; readonly manifest: UpdateManifest };

export type DownloadApplyResult =
  | { readonly status: 'applying'; readonly bundleId: string; readonly version: string }
  | { readonly status: 'unsupported' }
  | { readonly status: 'error'; readonly reason: string };

export type BundleListResult =
  | { readonly status: 'ok'; readonly bundles: readonly NativeBundleInfo[] }
  | { readonly status: 'unsupported'; readonly bundles: readonly [] }
  | { readonly status: 'error'; readonly bundles: readonly []; readonly reason: string };

export type RollbackResult =
  | { readonly status: 'applying'; readonly bundleId: string; readonly version: string }
  | { readonly status: 'unsupported' }
  | { readonly status: 'error'; readonly reason: string };

export type ResetResult =
  | { readonly status: 'applying' }
  | { readonly status: 'unsupported' }
  | { readonly status: 'error'; readonly reason: string };

export interface UpdateCheckOptions {
  readonly manifestUrl?: string;
  readonly timeoutMs?: number;
  readonly fetchImpl?: typeof fetch | null;
}

export interface UpdateServiceOptions {
  readonly adapter?: NativeUpdaterAdapter;
  readonly manifestUrl?: string;
  readonly timeoutMs?: number;
  readonly fetchImpl?: typeof fetch | null;
}

const MAX_TIMEOUT_MS = 60000;

function errorReason(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) return error.message;
  return 'unknown-error';
}

function normalizeTimeout(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return fallback;
  return Math.min(value, MAX_TIMEOUT_MS);
}

function isInvalidBundleStatus(status: string): boolean {
  return (
    status === 'error' ||
    status === 'deleted' ||
    status === 'deleting' ||
    status === 'downloading'
  );
}

function timeValue(downloaded: string): number {
  const parsed = Date.parse(downloaded);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Вызывает терминальную нативную операцию (`set`/`reset`), которая
 * перезагружает приложение: Promise плагина может не разрешиться, поэтому
 * результат не ожидается и reject гасится. `false` — только синхронная ошибка
 * вызова (например, отсутствующий плагин/исключение до возврата Promise).
 */
function invokeTerminal(call: () => Promise<boolean>): boolean {
  try {
    const pending = call();
    void pending.catch(() => false);
    return true;
  } catch {
    return false;
  }
}

export class UpdateService {
  private readonly adapter: NativeUpdaterAdapter;
  private readonly manifestUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch | null;
  private appReadyAttempted = false;
  private lastAppliedBundleId: string | null = null;

  constructor(options: UpdateServiceOptions = {}) {
    this.adapter = options.adapter ?? capacitorUpdaterAdapter;
    this.manifestUrl = options.manifestUrl ?? MANIFEST_URL;
    this.timeoutMs = normalizeTimeout(options.timeoutMs, MANIFEST_TIMEOUT_MS);
    this.fetchImpl = options.fetchImpl === undefined ? defaultFetch() : options.fetchImpl;
  }

  async isNativeSupported(): Promise<boolean> {
    try {
      return await this.adapter.isSupported();
    } catch {
      return false;
    }
  }

  /**
   * Версия нативного APK (`current().native`) для `minNativeVersion`.
   * В браузере/при ошибке/пустом значении — fallback APP_VERSION.
   */
  async nativeVersion(): Promise<string> {
    return resolveNativeVersion(this.adapter);
  }

  /**
   * Неблокирующая проверка manifest.json. Сеть/таймаут/оффлайн/не-2xx —
   * тихий `offline`; битый JSON/схема — `invalid`; версия не новее — `none`;
   * minNativeVersion выше нативной — `blocked`; иначе `available`.
   */
  async check(
    currentVersion: string,
    nativeVersion: string,
    opts: UpdateCheckOptions = {},
  ): Promise<UpdateCheckResult> {
    const url = opts.manifestUrl ?? this.manifestUrl;
    const timeoutMs = normalizeTimeout(opts.timeoutMs, this.timeoutMs);
    const fetchFn = opts.fetchImpl === undefined ? this.fetchImpl : opts.fetchImpl;
    if (fetchFn === null) return { status: 'offline' };
    if (typeof AbortSignal === 'undefined' || typeof AbortSignal.timeout !== 'function') {
      return { status: 'offline' };
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const signal = AbortSignal.timeout(timeoutMs);
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error('manifest-timeout'));
        }, timeoutMs);
      });
      let text = '';
      try {
        const fetchPromise = fetchFn(url, { signal });
        const response = await Promise.race([fetchPromise, timeoutPromise]);
        if (!response.ok) return { status: 'offline' };
        text = await Promise.race([response.text(), timeoutPromise]);
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
      const manifest = parseUpdateManifest(text);
      if (manifest === null) return { status: 'invalid' };
      if (!isNewer(manifest.version, currentVersion)) return { status: 'none' };
      const nativeCompare = compareSemver(manifest.minNativeVersion, nativeVersion);
      if (nativeCompare === null || nativeCompare > 0) {
        return { status: 'blocked', manifest };
      }
      return { status: 'available', manifest };
    } catch {
      return { status: 'offline' };
    }
  }

  /**
   * На native: download(url, version) с прогрессом → set(id) без ожидания
   * (set терминален и перезагружает приложение) → `applying`. `reload()` не
   * вызывается: set сам перезапускает приложение. Ошибки загрузки → `error`;
   * в браузере → `unsupported`.
   */
  async downloadAndApply(
    manifest: UpdateManifest,
    onProgress?: (percent: number) => void,
  ): Promise<DownloadApplyResult> {
    try {
      if (!(await this.adapter.isSupported())) return { status: 'unsupported' };
      let lastPercent = -1;
      const report = (percent: number): void => {
        if (!Number.isFinite(percent)) return;
        const clamped = Math.max(0, Math.min(100, Math.round(percent)));
        if (clamped === lastPercent) return;
        lastPercent = clamped;
        if (onProgress !== undefined) {
          try {
            onProgress(clamped);
          } catch {
            // обработчик прогресса не должен ломать загрузку
          }
        }
      };
      const bundle = await this.adapter.download(manifest.url, manifest.version, report);
      if (bundle === null || bundle.id.length === 0) {
        return { status: 'error', reason: 'download-failed' };
      }
      if (!invokeTerminal(() => this.adapter.set(bundle.id))) {
        return { status: 'error', reason: 'set-failed' };
      }
      this.lastAppliedBundleId = bundle.id;
      return { status: 'applying', bundleId: bundle.id, version: bundle.version };
    } catch (error) {
      return { status: 'error', reason: errorReason(error) };
    }
  }

  async listBundles(): Promise<BundleListResult> {
    try {
      if (!(await this.adapter.isSupported())) return { status: 'unsupported', bundles: [] };
      const bundles = await this.adapter.list();
      return { status: 'ok', bundles: [...bundles] };
    } catch (error) {
      return { status: 'error', bundles: [], reason: errorReason(error) };
    }
  }

  /** Выбирает предыдущий сохранённый пакет из list() и инициирует set(id). */
  async rollbackPrevious(): Promise<RollbackResult> {
    try {
      if (!(await this.adapter.isSupported())) return { status: 'unsupported' };
      const bundles = await this.adapter.list();
      let currentId: string | null = null;
      try {
        const current = await this.adapter.current();
        if (current !== null) currentId = current.id;
      } catch {
        currentId = null;
      }
      if (currentId === null) currentId = this.lastAppliedBundleId;
      const candidates = bundles
        .filter(
          (bundle) =>
            bundle.id !== 'builtin' &&
            bundle.id !== currentId &&
            !isInvalidBundleStatus(bundle.status),
        )
        .sort((a, b) => timeValue(b.downloaded) - timeValue(a.downloaded));
      const target = candidates[0];
      if (target === undefined) return { status: 'error', reason: 'no-previous-bundle' };
      if (!invokeTerminal(() => this.adapter.set(target.id))) {
        return { status: 'error', reason: 'set-failed' };
      }
      this.lastAppliedBundleId = target.id;
      return { status: 'applying', bundleId: target.id, version: target.version };
    } catch (error) {
      return { status: 'error', reason: errorReason(error) };
    }
  }

  /**
   * Сброс к базовой версии, зашитой в APK: reset() терминален и перезагружает
   * приложение, поэтому его Promise не ожидается; успех — `applying`.
   */
  async resetToBuiltin(): Promise<ResetResult> {
    try {
      if (!(await this.adapter.isSupported())) return { status: 'unsupported' };
      if (!invokeTerminal(() => this.adapter.reset())) {
        return { status: 'error', reason: 'reset-failed' };
      }
      return { status: 'applying' };
    } catch (error) {
      return { status: 'error', reason: errorReason(error) };
    }
  }

  /**
   * notifyAppReady вызывается ровно один раз за запуск на native;
   * в браузере/при неподдерживаемом адаптере — false без вызова плагина.
   */
  async notifyAppReady(): Promise<boolean> {
    if (this.appReadyAttempted) return false;
    this.appReadyAttempted = true;
    try {
      if (!(await this.adapter.isSupported())) return false;
      return await this.adapter.notifyAppReady();
    } catch {
      return false;
    }
  }
}

function defaultFetch(): typeof fetch | null {
  if (typeof fetch === 'function') return fetch;
  return null;
}
