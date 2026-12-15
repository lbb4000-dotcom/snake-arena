import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Haptics } from '../../src/audio/haptics';
import { attachNativeHaptics } from '../../src/native/haptics';

const nativeHaptics = vi.hoisted(() => ({
  isNativePlatform: vi.fn(() => true),
  impact: vi.fn(),
  vibrate: vi.fn(),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: nativeHaptics.isNativePlatform },
}));

vi.mock('@capacitor/haptics', () => ({
  Haptics: {
    impact: nativeHaptics.impact,
    vibrate: nativeHaptics.vibrate,
  },
  ImpactStyle: { Heavy: 'HEAVY', Medium: 'MEDIUM', Light: 'LIGHT' },
}));

beforeEach(() => {
  vi.clearAllMocks();
  nativeHaptics.isNativePlatform.mockReturnValue(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('attachNativeHaptics: асинхронный fallback (H-1)', () => {
  it('отклоняющий impact → вызван navigator.vibrate', async () => {
    const navigatorVibrate = vi.fn(() => true);
    vi.stubGlobal('navigator', { vibrate: navigatorVibrate });
    nativeHaptics.impact.mockRejectedValue(new Error('impact failed'));
    nativeHaptics.vibrate.mockResolvedValue(undefined);
    const haptics = new Haptics();
    await attachNativeHaptics(haptics);
    expect(haptics.nativeSupported).toBe(true);

    expect(haptics.vibrate('kill')).toBe(true);
    await vi.waitFor(() => {
      expect(navigatorVibrate).toHaveBeenCalledTimes(1);
    });
    expect(nativeHaptics.impact).toHaveBeenCalledWith({ style: 'HEAVY' });
    expect(navigatorVibrate).toHaveBeenCalledWith([20, 30, 40]);
  });

  it('отклоняющий vibrate → вызван navigator.vibrate', async () => {
    const navigatorVibrate = vi.fn(() => true);
    vi.stubGlobal('navigator', { vibrate: navigatorVibrate });
    nativeHaptics.impact.mockResolvedValue(undefined);
    nativeHaptics.vibrate.mockRejectedValue(new Error('vibrate failed'));
    const haptics = new Haptics();
    await attachNativeHaptics(haptics);

    expect(haptics.vibrate('victory')).toBe(true);
    await vi.waitFor(() => {
      expect(navigatorVibrate).toHaveBeenCalledTimes(1);
    });
    expect(navigatorVibrate).toHaveBeenCalledWith([40, 40, 80]);
  });

  it('успешный нативный путь не вызывает navigator.vibrate', async () => {
    const navigatorVibrate = vi.fn(() => true);
    vi.stubGlobal('navigator', { vibrate: navigatorVibrate });
    nativeHaptics.impact.mockResolvedValue(undefined);
    nativeHaptics.vibrate.mockResolvedValue(undefined);
    const haptics = new Haptics();
    await attachNativeHaptics(haptics);

    expect(haptics.vibrate('shield')).toBe(true);
    await vi.waitFor(() => {
      expect(nativeHaptics.vibrate).toHaveBeenCalled();
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(nativeHaptics.impact).toHaveBeenCalledWith({ style: 'LIGHT' });
    expect(navigatorVibrate).not.toHaveBeenCalled();
  });
});
