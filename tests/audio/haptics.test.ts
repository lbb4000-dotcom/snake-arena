import { describe, expect, it } from 'vitest';
import {
  HAPTIC_KINDS,
  HAPTIC_PATTERNS,
  Haptics,
  SIGNAL_HAPTIC,
} from '../../src/audio/haptics';

describe('Haptics: паттерны и включение', () => {
  it('паттерны точно соответствуют ТЗ', () => {
    expect(HAPTIC_PATTERNS.kill).toEqual([20, 30, 40]);
    expect(HAPTIC_PATTERNS.potion).toEqual([15]);
    expect(HAPTIC_PATTERNS.bossHit).toEqual([30]);
    expect(HAPTIC_PATTERNS.shield).toEqual([25]);
    expect(HAPTIC_PATTERNS.victory).toEqual([40, 40, 80]);
    expect(HAPTIC_KINDS).toHaveLength(5);
    expect(new Set(HAPTIC_KINDS).size).toBe(5);
  });

  it('vibrate передаёт паттерн инъецированной функции', () => {
    const calls: (number | number[])[] = [];
    const haptics = new Haptics({
      vibrate: (pattern) => {
        calls.push(pattern);
        return true;
      },
    });
    expect(haptics.supported).toBe(true);
    expect(haptics.enabled).toBe(true);
    expect(haptics.vibrate('kill')).toBe(true);
    expect(haptics.vibrate('potion')).toBe(true);
    expect(haptics.vibrate('bossHit')).toBe(true);
    expect(haptics.vibrate('shield')).toBe(true);
    expect(haptics.vibrate('victory')).toBe(true);
    expect(calls).toEqual([
      [20, 30, 40],
      [15],
      [30],
      [25],
      [40, 40, 80],
    ]);
  });

  it('выключенная вибрация не вызывает функцию', () => {
    let calls = 0;
    const haptics = new Haptics({
      enabled: false,
      vibrate: () => {
        calls++;
        return true;
      },
    });
    expect(haptics.enabled).toBe(false);
    expect(haptics.vibrate('kill')).toBe(false);
    expect(calls).toBe(0);

    haptics.setEnabled(true);
    expect(haptics.vibrate('kill')).toBe(true);
    expect(calls).toBe(1);

    haptics.setEnabled(false);
    expect(haptics.vibrate('victory')).toBe(false);
    expect(calls).toBe(1);
  });

  it('без API вибрации — безопасный no-op', () => {
    const haptics = new Haptics({ vibrate: null });
    expect(haptics.supported).toBe(false);
    expect(haptics.vibrate('bossHit')).toBe(false);
    expect(haptics.vibrate('victory')).toBe(false);
  });

  it('исключение в функции вибрации не ломает игру', () => {
    const haptics = new Haptics({
      vibrate: () => {
        throw new Error('vibrate запрещён');
      },
    });
    expect(haptics.vibrate('shield')).toBe(false);
  });

  it('ложный ответ функции возвращает false', () => {
    const haptics = new Haptics({ vibrate: () => false });
    expect(haptics.vibrate('potion')).toBe(false);
  });

  it('в node без navigator.vibrate движок безопасно no-op', () => {
    const haptics = new Haptics();
    expect(haptics.supported).toBe(false);
    expect(haptics.vibrate('kill')).toBe(false);
  });

  it('SIGNAL_HAPTIC сопоставляет только нужные сигналы', () => {
    expect(SIGNAL_HAPTIC.kill).toBe('kill');
    expect(SIGNAL_HAPTIC.potion).toBe('potion');
    expect(SIGNAL_HAPTIC['boss-hit']).toBe('bossHit');
    expect(SIGNAL_HAPTIC.shield).toBe('shield');
    expect(SIGNAL_HAPTIC.victory).toBe('victory');
    expect(SIGNAL_HAPTIC.crystal).toBeUndefined();
    expect(SIGNAL_HAPTIC.chest).toBeUndefined();
  });

  it('нативный вибро-выход приоритетнее navigator.vibrate (6А)', () => {
    let nativeCalls = 0;
    let browserCalls = 0;
    const haptics = new Haptics({
      vibrate: () => {
        browserCalls++;
        return true;
      },
    });
    haptics.setNativeVibrate((kind, pattern) => {
      nativeCalls++;
      expect(kind).toBe('kill');
      expect(pattern).toEqual([20, 30, 40]);
      return true;
    });
    expect(haptics.nativeSupported).toBe(true);
    expect(haptics.vibrate('kill')).toBe(true);
    expect(nativeCalls).toBe(1);
    expect(browserCalls).toBe(0);
  });

  it('нативный возврат false откатывается на navigator.vibrate', () => {
    let browserCalls = 0;
    const haptics = new Haptics({ vibrate: () => ++browserCalls > 0 });
    haptics.setNativeVibrate(() => false);
    expect(haptics.vibrate('potion')).toBe(true);
    expect(browserCalls).toBe(1);
  });

  it('исключение в нативном пути не ломает и откатывается', () => {
    let browserCalls = 0;
    const haptics = new Haptics({ vibrate: () => ++browserCalls > 0 });
    haptics.setNativeVibrate(() => {
      throw new Error('native haptics запрещён');
    });
    expect(haptics.vibrate('bossHit')).toBe(true);
    expect(browserCalls).toBe(1);
  });

  it('снятие нативного выхода возвращает прежний путь', () => {
    let browserCalls = 0;
    const haptics = new Haptics({ vibrate: () => ++browserCalls > 0 });
    haptics.setNativeVibrate(() => true);
    expect(haptics.nativeSupported).toBe(true);
    haptics.setNativeVibrate(null);
    expect(haptics.nativeSupported).toBe(false);
    expect(haptics.vibrate('shield')).toBe(true);
    expect(browserCalls).toBe(1);
  });

  it('асинхронный нативный false откатывается на navigator.vibrate', async () => {
    let browserCalls = 0;
    const haptics = new Haptics({
      vibrate: () => {
        browserCalls++;
        return true;
      },
    });
    haptics.setNativeVibrate(() => Promise.resolve(false));
    expect(haptics.vibrate('potion')).toBe(true);
    expect(browserCalls).toBe(0);
    await Promise.resolve();
    await Promise.resolve();
    expect(browserCalls).toBe(1);
  });

  it('reject асинхронного нативного пути откатывается на navigator.vibrate', async () => {
    let browserCalls = 0;
    const haptics = new Haptics({
      vibrate: () => {
        browserCalls++;
        return true;
      },
    });
    haptics.setNativeVibrate(() => Promise.reject(new Error('native failed')));
    expect(haptics.vibrate('bossHit')).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(browserCalls).toBe(1);
  });

  it('успешный асинхронный нативный путь не вызывает браузерный fallback', async () => {
    let browserCalls = 0;
    const haptics = new Haptics({
      vibrate: () => {
        browserCalls++;
        return true;
      },
    });
    haptics.setNativeVibrate(() => Promise.resolve(true));
    expect(haptics.vibrate('victory')).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(browserCalls).toBe(0);
  });

  it('выключенная вибрация отменяет и отложенный fallback асинхронного нативного пути', async () => {
    let browserCalls = 0;
    const haptics = new Haptics({
      vibrate: () => {
        browserCalls++;
        return true;
      },
    });
    haptics.setNativeVibrate(() => Promise.reject(new Error('native failed')));
    expect(haptics.vibrate('kill')).toBe(true);
    haptics.setEnabled(false);
    await Promise.resolve();
    await Promise.resolve();
    expect(browserCalls).toBe(0);
  });
});
