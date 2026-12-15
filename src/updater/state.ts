/**
 * Чистая машина состояний UI обновлений (без DOM и сети):
 * idle → checking → none/offline/available/blocked/error; available →
 * downloading(percent) → applying → error/unsupported. «Позже» скрывает
 * плашку до следующей проверки/сессии (следующий startCheck сбрасывает
 * скрытие). Все некорректные переходы игнорируются без исключений.
 */
import type { UpdateCheckResult } from './service';
import type { UpdateManifest } from './manifest';

export type UpdateUiState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'checking' }
  | { readonly kind: 'none' }
  | { readonly kind: 'offline' }
  | { readonly kind: 'available'; readonly manifest: UpdateManifest }
  | { readonly kind: 'downloading'; readonly manifest: UpdateManifest; readonly percent: number }
  | { readonly kind: 'applying'; readonly manifest: UpdateManifest; readonly percent: number }
  | { readonly kind: 'error'; readonly reason: string }
  | { readonly kind: 'blocked'; readonly manifest: UpdateManifest }
  | { readonly kind: 'unsupported' };

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export class UpdateUiMachine {
  private state: UpdateUiState = { kind: 'idle' };
  private dismissedVersion: string | null = null;

  get current(): UpdateUiState {
    return this.state;
  }

  get isBusy(): boolean {
    const kind = this.state.kind;
    return kind === 'checking' || kind === 'downloading' || kind === 'applying';
  }

  get dismissed(): string | null {
    return this.dismissedVersion;
  }

  startCheck(): boolean {
    if (this.isBusy) return false;
    this.dismissedVersion = null;
    this.state = { kind: 'checking' };
    return true;
  }

  applyCheckResult(result: UpdateCheckResult): UpdateUiState {
    switch (result.status) {
      case 'available': {
        if (this.dismissedVersion === result.manifest.version) {
          this.state = { kind: 'idle' };
        } else {
          this.state = { kind: 'available', manifest: result.manifest };
        }
        break;
      }
      case 'none':
        this.state = { kind: 'none' };
        break;
      case 'offline':
        this.state = { kind: 'offline' };
        break;
      case 'blocked':
        this.state = { kind: 'blocked', manifest: result.manifest };
        break;
      case 'invalid':
        this.state = { kind: 'error', reason: 'invalid-manifest' };
        break;
    }
    return this.state;
  }

  startDownload(manifest: UpdateManifest): boolean {
    if (this.state.kind !== 'available') return false;
    this.state = { kind: 'downloading', manifest, percent: 0 };
    return true;
  }

  setProgress(percent: number): boolean {
    if (this.state.kind !== 'downloading') return false;
    const next = clampPercent(percent);
    if (next === this.state.percent) return false;
    this.state = { kind: 'downloading', manifest: this.state.manifest, percent: next };
    return true;
  }

  setApplying(): boolean {
    if (this.state.kind !== 'downloading') return false;
    this.state = { kind: 'applying', manifest: this.state.manifest, percent: this.state.percent };
    return true;
  }

  setError(reason: string): void {
    const text = typeof reason === 'string' && reason.trim().length > 0 ? reason : 'unknown';
    this.state = { kind: 'error', reason: text };
  }

  setUnsupported(): void {
    this.state = { kind: 'unsupported' };
  }

  dismissAvailable(): boolean {
    if (this.state.kind !== 'available') return false;
    this.dismissedVersion = this.state.manifest.version;
    this.state = { kind: 'idle' };
    return true;
  }

  simulate(manifest: UpdateManifest): void {
    this.dismissedVersion = null;
    this.state = { kind: 'available', manifest };
  }

  reset(): void {
    this.dismissedVersion = null;
    this.state = { kind: 'idle' };
  }
}
