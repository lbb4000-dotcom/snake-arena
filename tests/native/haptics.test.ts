import { describe, expect, it } from 'vitest';
import { Haptics } from '../../src/audio/haptics';
import { attachNativeHaptics } from '../../src/native/haptics';

describe('attachNativeHaptics (этап 6А)', () => {
  it('в не-native окружении безопасен и не активирует нативный выход', async () => {
    const haptics = new Haptics({ vibrate: null });
    expect(haptics.nativeSupported).toBe(false);
    await expect(attachNativeHaptics(haptics)).resolves.toBeUndefined();
    // В node/Capacitor это не нативная платформа → остаётся navigator.vibrate.
    expect(haptics.nativeSupported).toBe(false);
    expect(haptics.vibrate('victory')).toBe(false);
  });

  it('не ломает обычный вибро-путь при недоступности нативного API', async () => {
    let calls = 0;
    const haptics = new Haptics({
      vibrate: () => {
        calls++;
        return true;
      },
    });
    await attachNativeHaptics(haptics);
    expect(haptics.vibrate('kill')).toBe(true);
    expect(calls).toBe(1);
  });
});