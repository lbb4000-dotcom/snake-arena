/**
 * Нативный вибро-мост этапа 6А: подключает @capacitor/haptics к существующему
 * `Haptics` (src/audio/haptics.ts). Всё через динамический импорт и try/catch;
 * в браузере и в тестах поведение не меняется — мост просто не активируется.
 */
import { Haptics } from '../audio/haptics';
import type { HapticKind } from '../audio/haptics';

/**
 * Подключает нативный вибро-выход к экземпляру `Haptics`. Вызывается на
 * старте приложения; после этого `Haptics.vibrate` предпочитает
 * `@capacitor/haptics`, а при недоступности/ошибке (включая reject
 * асинхронного `impact`/`vibrate`) — откатывается на `navigator.vibrate`.
 */
export async function attachNativeHaptics(haptics: Haptics): Promise<void> {
  try {
    const { Capacitor } = await import('@capacitor/core');
    if (!Capacitor.isNativePlatform()) return;
    const { Haptics: NativeHaptics, ImpactStyle } =
      await import('@capacitor/haptics');
    haptics.setNativeVibrate(
      (kind: HapticKind, pattern: number[]): Promise<boolean> => {
        const duration = pattern.length > 0 ? (pattern[0] ?? 30) : 30;
        const styleMap: Readonly<
          Record<HapticKind, import('@capacitor/haptics').ImpactStyle>
        > = {
          kill: ImpactStyle.Heavy,
          potion: ImpactStyle.Light,
          bossHit: ImpactStyle.Medium,
          shield: ImpactStyle.Light,
          victory: ImpactStyle.Medium,
        };
        const style = styleMap[kind];
        return Promise.resolve()
          .then(() => NativeHaptics.impact({ style }))
          .then(() => NativeHaptics.vibrate({ duration }))
          .then(() => true)
          .catch(() => false);
      },
    );
  } catch {
    /* native haptics недоступны — остаётся navigator.vibrate */
  }
}