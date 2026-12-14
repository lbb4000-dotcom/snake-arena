import { describe, expect, it } from 'vitest';
import {
  SPLASH_HARD_TIMEOUT,
  SPLASH_LAST_STEP,
  SPLASH_MARQUEE_TEXT,
  SPLASH_MIN_DURATION,
  SPLASH_STEPS,
  SplashMachine,
} from '../../src/ui/splash-state';

describe('SplashMachine: константы и шаги', () => {
  it('шаги, подписи и прогресс соответствуют ТЗ', () => {
    expect(SPLASH_STEPS.map((step) => step.label)).toEqual([
      'Подготовка арены…',
      'Генерация атласа…',
      'Загрузка мира…',
      'Готово!',
    ]);
    expect(SPLASH_STEPS.map((step) => step.progress)).toEqual([0.12, 0.45, 0.78, 1]);
    expect(SPLASH_LAST_STEP).toBe(3);
    expect(SPLASH_MIN_DURATION).toBe(1.2);
    expect(SPLASH_HARD_TIMEOUT).toBe(2.2);
  });

  it('текст marquee совпадает с ТЗ', () => {
    expect(SPLASH_MARQUEE_TEXT).toBe(
      '★ SNAKE ARENA: HYPER EVOLUTION ★ РУКОВОДИТЕЛЬ ПРОЕКТА — АРТЁМ КУЗЬМИН ★ ' +
        'СОБИРАЙ КРИСТАЛЛЫ И ЗЕЛЬЯ ★ ПОБЕЖДАЙ БОССОВ АРЕНЫ ★',
    );
  });

  it('начальное состояние: шаг 0, прогресс 0, не готов, не завершён', () => {
    const machine = new SplashMachine();
    expect(machine.stepIndex).toBe(0);
    expect(machine.progress).toBe(0);
    expect(machine.ready).toBe(false);
    expect(machine.canSkip).toBe(false);
    expect(machine.finished).toBe(false);
    expect(machine.timedOut).toBe(false);
    expect(machine.elapsed).toBe(0);
  });
});

describe('SplashMachine: переходы шагов и прогресс', () => {
  it('advance двигает шаг вперёд, прогресс монотонен', () => {
    const machine = new SplashMachine();
    machine.advance(1);
    expect(machine.stepIndex).toBe(1);
    expect(machine.progress).toBe(0.45);
    machine.advance(0);
    expect(machine.stepIndex).toBe(1);
    expect(machine.progress).toBe(0.45);
    machine.advance(2);
    expect(machine.stepIndex).toBe(2);
    expect(machine.progress).toBe(0.78);
    expect(machine.ready).toBe(false);
  });

  it('последний шаг «Готово!» выставляет ready и прогресс 1', () => {
    const machine = new SplashMachine();
    machine.advance(3);
    expect(machine.stepIndex).toBe(3);
    expect(machine.step.label).toBe('Готово!');
    expect(machine.progress).toBe(1);
    expect(machine.ready).toBe(true);
  });

  it('markReady выставляет шаг 3 и прогресс 1', () => {
    const machine = new SplashMachine();
    machine.advance(1);
    machine.markReady();
    expect(machine.stepIndex).toBe(3);
    expect(machine.progress).toBe(1);
    expect(machine.ready).toBe(true);
  });

  it('некорректный шаг даёт RangeError', () => {
    const machine = new SplashMachine();
    expect(() => machine.advance(-1)).toThrow(RangeError);
    expect(() => machine.advance(4)).toThrow(RangeError);
    expect(() => machine.advance(1.5)).toThrow(RangeError);
  });
});

describe('SplashMachine: готовность, пропуск и тайминги', () => {
  it('canSkip и finish недоступны до готовности и минимума 1.2 с', () => {
    const machine = new SplashMachine();
    machine.advance(3);
    expect(machine.canSkip).toBe(false);
    expect(machine.finish()).toBe(false);
    machine.tick(0.5);
    expect(machine.canSkip).toBe(false);
    expect(machine.finish()).toBe(false);
    machine.tick(0.69);
    expect(machine.canSkip).toBe(false);
    machine.tick(0.02);
    expect(machine.canSkip).toBe(true);
    expect(machine.finish()).toBe(true);
    expect(machine.finished).toBe(true);
    expect(machine.timedOut).toBe(false);
  });

  it('готовность после минимума: ready в 1.5 с сразу разрешает пропуск', () => {
    const machine = new SplashMachine();
    machine.tick(1.5);
    expect(machine.ready).toBe(false);
    expect(machine.canSkip).toBe(false);
    machine.markReady();
    expect(machine.ready).toBe(true);
    expect(machine.canSkip).toBe(true);
    expect(machine.finish()).toBe(true);
  });

  it('жёсткий таймаут 2.2 с закрывает экран даже без готовности', () => {
    const machine = new SplashMachine();
    machine.advance(1);
    expect(machine.tick(2.0)).toBe(false);
    expect(machine.finished).toBe(false);
    expect(machine.tick(0.25)).toBe(true);
    expect(machine.finished).toBe(true);
    expect(machine.timedOut).toBe(true);
    expect(machine.canSkip).toBe(false);
    expect(machine.progress).toBe(0.45);
  });

  it('tick с нечисловым/отрицательным dt игнорируется; после finished не меняется', () => {
    const machine = new SplashMachine();
    machine.tick(-1);
    machine.tick(Number.NaN);
    expect(machine.elapsed).toBe(0);
    machine.tick(3);
    expect(machine.finished).toBe(true);
    expect(machine.timedOut).toBe(true);
    const elapsed = machine.elapsed;
    expect(machine.tick(5)).toBe(true);
    expect(machine.elapsed).toBe(elapsed);
  });

  it('опции ограничены: hard ≤ 2.2, min ≤ hard', () => {
    const machine = new SplashMachine({ minDuration: 5, hardTimeout: 10 });
    expect(machine.hardTimeout).toBe(2.2);
    expect(machine.minDuration).toBe(2.2);
    const short = new SplashMachine({ minDuration: 0.4, hardTimeout: 1.5 });
    expect(short.hardTimeout).toBe(1.5);
    expect(short.minDuration).toBe(0.4);
    const invalid = new SplashMachine({ minDuration: Number.NaN, hardTimeout: Number.NaN });
    expect(invalid.hardTimeout).toBe(2.2);
    expect(invalid.minDuration).toBe(0);
  });
});
