/**
 * Обработка системной кнопки «Назад» на нативной платформе (этап 6А).
 *
 * Чистая часть — `resolveBackAction`: маппинг состояния приложения в действие
 * (без DOM и без @capacitor) и покрывается unit-тестами. `resolveBackScreen`
 * и `hasRunResults` учитывают экран результатов Blitz/кампании, чтобы Back с
 * завершённого забега вёл в меню, а не в паузу. `BackButtonController`
 * регистрирует listener `@capacitor/app` только на нативной платформе
 * (динамический импорт + try/catch); в обычном браузере — безопасный no-op.
 */
import type { PluginListenerHandle } from '@capacitor/core';

export type BackScreen = 'menu' | 'playing' | 'paused' | 'results';
export type BackMenuTab = 'game' | 'garage' | 'settings' | 'creator';
export type BackAction =
  | 'pause'
  | 'closeOverlay'
  | 'showMenu'
  | 'gameTab'
  | 'exit';

export interface BackState {
  /**
   * Экран для обработки Back: `ScreenState.current`, пропущенный через
   * `resolveBackScreen` (завершённый забег → `'results'`).
   */
  readonly screen: BackScreen;
  /** Открыто ли главное меню. */
  readonly menuOpen: boolean;
  /** Активная вкладка главного меню. */
  readonly menuTab: BackMenuTab;
  /** Открыт ли оверлей поверх (гараж/настройки). */
  readonly overlayOpen: boolean;
}

/** Минимальное состояние мира для определения экрана результатов. */
export interface BackWorldState {
  readonly mode: string;
  readonly finished: boolean;
  readonly campaignPhase: string;
}

/**
 * true, если забег завершён: Blitz (`mode: 'treasure'`) с `world.finished`
 * или кампания в терминальной фазе `victory`/`defeat`/`complete`.
 * Classic и активные фазы кампании результатами не считаются.
 */
export function hasRunResults(world: BackWorldState): boolean {
  if (world.mode === 'treasure') return world.finished === true;
  if (world.mode === 'campaign') {
    return (
      world.campaignPhase === 'victory' ||
      world.campaignPhase === 'defeat' ||
      world.campaignPhase === 'complete'
    );
  }
  return false;
}

/**
 * Экран приложения для Back с учётом результатов: если игра ещё числится
 * `playing`, но забег завершён, возвращается `'results'` (Back → меню, не пауза).
 */
export function resolveBackScreen(screen: BackScreen, results: boolean): BackScreen {
  if (screen === 'playing' && results) return 'results';
  return screen;
}

/**
 * Чистый маппинг состояния в действие кнопки «Назад»:
 *  - открытый оверлей → закрыть его;
 *  - игра → пауза;
 *  - пауза/результаты → главное меню;
 *  - меню на не-«Игра» вкладке → вернуться на «Игра»;
 *  - меню на корневой вкладке «Игра» без оверлеев → выход/сворачивание.
 */
export function resolveBackAction(state: BackState): BackAction {
  if (state.overlayOpen) return 'closeOverlay';
  switch (state.screen) {
    case 'playing':
      return 'pause';
    case 'paused':
    case 'results':
      return 'showMenu';
    case 'menu':
      if (state.menuOpen && state.menuTab !== 'game') return 'gameTab';
      return 'exit';
  }
}

export type BackActionCallback = (action: Exclude<BackAction, 'exit'>) => void;

/**
 * Адаптер системной кнопки «Назад». Регистрируется только на Android/iOS;
 * «Назад» из корневой вкладки меню сворачивает/закрывает приложение нативно.
 */
export class BackButtonController {
  private handle: PluginListenerHandle | null = null;
  private nativeApp: typeof import('@capacitor/app') | null = null;

  constructor(
    private readonly getState: () => BackState,
    private readonly onAction: BackActionCallback,
  ) {}

  /** Регистрирует listener кнопки «Назад». Безопасен в браузере и node. */
  async attach(): Promise<void> {
    if (this.handle !== null) return;
    try {
      const { Capacitor } = await import('@capacitor/core');
      if (!Capacitor.isNativePlatform()) return;
      const app = await import('@capacitor/app');
      this.nativeApp = app;
      this.handle = await app.App.addListener('backButton', () => {
        void this.handleBack();
      });
    } catch {
      this.handle = null;
      this.nativeApp = null;
    }
  }

  /** Убирает listener; безопасен в любом состоянии. */
  detach(): void {
    const handle = this.handle;
    this.handle = null;
    this.nativeApp = null;
    if (handle !== null) {
      try {
        void handle.remove();
      } catch {
        /* no-op */
      }
    }
  }

  private handleBack(): void {
    const app = this.nativeApp;
    if (app === null) return;
    const action = resolveBackAction(this.getState());
    if (action === 'exit') {
      void this.exitNative(app);
      return;
    }
    this.onAction(action);
  }

  private async exitNative(
    app: typeof import('@capacitor/app'),
  ): Promise<void> {
    try {
      await app.App.minimizeApp();
    } catch {
      try {
        await app.App.exitApp();
      } catch {
        /* no-op */
      }
    }
  }
}