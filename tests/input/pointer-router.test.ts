import { describe, expect, it } from 'vitest';
import {
  DOUBLE_TAP_BOOST_SECONDS,
  DOUBLE_TAP_DISTANCE,
  DOUBLE_TAP_WINDOW,
  FOLLOW_TAP_INDICATOR_SECONDS,
  JOYSTICK_DEAD_ZONE,
  JOYSTICK_RADIUS,
  PointerRouter,
} from '../../src/input/pointer-router';
import type { ControlMode } from '../../src/input/pointer-router';

function touch(pointerId: number, x: number, y: number) {
  return { pointerId, x, y, pointerType: 'touch' as const };
}

function mouse(pointerId: number, x: number, y: number) {
  return { pointerId, x, y, pointerType: 'mouse' as const };
}

function makeRouter(mode: ControlMode = 'joystick', width = 390, height = 844): PointerRouter {
  const router = new PointerRouter(mode);
  router.setViewport(width, height);
  return router;
}

describe('PointerRouter: джойстик', () => {
  it('плавающий джойстик: появляется под пальцем, ведёт курс и исчезает при отпускании', () => {
    const router = makeRouter();
    router.pointerDown({ ...touch(1, 100, 500), target: 'field' });
    expect(router.joystick.active).toBe(true);
    expect(router.joystick.originX).toBe(100);
    expect(router.joystick.originY).toBe(500);
    expect(router.steering).toBe(false);
    expect(router.resolveAngle(1.25)).toBe(1.25);

    router.pointerMove({ pointerId: 1, x: 140, y: 470 });
    const expected = Math.atan2(-30, 40);
    expect(router.steering).toBe(true);
    expect(router.resolveAngle(0)).toBeCloseTo(expected, 9);
    expect(router.joystick.angle).toBeCloseTo(expected, 9);
    expect(router.joystick.strength).toBeGreaterThan(0);
    expect(router.joystick.knobX).toBeCloseTo(140, 6);
    expect(router.joystick.knobY).toBeCloseTo(470, 6);

    router.pointerUp(1);
    expect(router.steering).toBe(false);
    expect(router.joystick.active).toBe(false);
    expect(router.resolveAngle(0.5)).toBe(0.5);
    expect(router.activePointers).toBe(0);
  });

  it('dead zone ~6 px: вектор в зоне не меняет курс, за зоной — нормализуется', () => {
    const router = makeRouter();
    expect(JOYSTICK_DEAD_ZONE).toBe(6);
    router.pointerDown({ ...touch(2, 200, 300), target: 'field' });
    router.pointerMove({ pointerId: 2, x: 205, y: 300 });
    expect(router.steering).toBe(false);
    expect(router.resolveAngle(1.1)).toBe(1.1);
    router.pointerMove({ pointerId: 2, x: 206, y: 300 });
    expect(router.steering).toBe(false);
    router.pointerMove({ pointerId: 2, x: 207, y: 300 });
    expect(router.steering).toBe(true);
    expect(router.resolveAngle(0)).toBeCloseTo(0, 9);

    // Стик клампится радиусом, сила нормируется в 0..1.
    router.pointerMove({ pointerId: 2, x: 200 - 200, y: 300 });
    expect(router.joystick.strength).toBe(1);
    expect(router.joystick.knobX).toBeCloseTo(200 - JOYSTICK_RADIUS, 6);
    expect(router.resolveAngle(0)).toBeCloseTo(Math.PI, 9);
    expect(router.steering).toBe(true);

    // Возврат в мёртвую зону снова прекращает управление, не сбрасывая указатель.
    router.pointerMove({ pointerId: 2, x: 202, y: 301 });
    expect(router.steering).toBe(false);
    expect(router.joystick.active).toBe(true);
  });

  it('второй палец на поле — BOOST; его движение и отпускание не сбрасывают джойстик', () => {
    const router = makeRouter();
    router.pointerDown({ ...touch(1, 120, 520), target: 'field' });
    router.pointerMove({ pointerId: 1, x: 160, y: 520 });
    const steerAngle = router.resolveAngle(0);
    expect(router.steering).toBe(true);
    expect(router.boost).toBe(false);

    router.pointerDown({ ...touch(2, 260, 520), target: 'field' });
    expect(router.boost).toBe(true);
    expect(router.getPointerRole(2)).toBe('boost');
    expect(router.resolveAngle(0)).toBeCloseTo(steerAngle, 9);
    expect(router.steering).toBe(true);

    router.pointerMove({ pointerId: 2, x: 40, y: 100 });
    expect(router.resolveAngle(0)).toBeCloseTo(steerAngle, 9);
    expect(router.joystick.originX).toBe(120);
    expect(router.joystick.originY).toBe(520);

    router.pointerUp(2);
    expect(router.boost).toBe(false);
    expect(router.steering).toBe(true);
    expect(router.joystick.active).toBe(true);
    expect(router.resolveAngle(0)).toBeCloseTo(steerAngle, 9);

    router.pointerMove({ pointerId: 1, x: 120, y: 480 });
    expect(router.resolveAngle(0)).toBeCloseTo(-Math.PI / 2, 9);
  });

  it('кнопка BOOST: удержание включает буст, отпускание не трогает джойстик; суммирование удержаний', () => {
    const router = makeRouter();
    router.pointerDown({ ...touch(1, 100, 600), target: 'field' });
    router.pointerMove({ pointerId: 1, x: 130, y: 600 });
    const angle = router.resolveAngle(0);

    router.pointerDown({ ...touch(10, 330, 720), target: 'boost' });
    expect(router.boost).toBe(true);
    expect(router.getPointerRole(10)).toBe('boost');
    expect(router.joystick.active).toBe(true);
    expect(router.joystick.originX).toBe(100);
    expect(router.resolveAngle(0)).toBeCloseTo(angle, 9);

    router.pointerDown({ ...touch(11, 300, 600), target: 'field' });
    expect(router.getPointerRole(11)).toBe('boost');
    router.pointerUp(10);
    expect(router.boost).toBe(true);
    router.pointerUp(11);
    expect(router.boost).toBe(false);
    expect(router.steering).toBe(true);
    expect(router.resolveAngle(0)).toBeCloseTo(angle, 9);
  });

  it('UI-указатели (HUD/пауза/меню) игнорируются для управления', () => {
    const router = makeRouter();
    router.pointerDown({ ...touch(1, 100, 500), target: 'field' });
    router.pointerMove({ pointerId: 1, x: 150, y: 500 });
    const angle = router.resolveAngle(0);
    expect(angle).toBeCloseTo(0, 9);

    router.pointerDown({ ...touch(50, 350, 20), target: 'ui' });
    expect(router.getPointerRole(50)).toBe('ui');
    router.pointerMove({ pointerId: 50, x: 10, y: 10 });
    router.pointerUp(50);
    expect(router.resolveAngle(0)).toBeCloseTo(angle, 9);
    expect(router.steering).toBe(true);
    expect(router.boost).toBe(false);
    expect(router.joystick.originX).toBe(100);

    router.pointerDown({ ...mouse(51, 360, 24), target: 'ui' });
    router.pointerUp(51);
    expect(router.resolveAngle(0)).toBeCloseTo(angle, 9);
    expect(router.joystick.active).toBe(true);
  });
});

describe('PointerRouter: режим «тык и полёт» (follow)', () => {
  it('тап задаёт курс от центра экрана; после отпускания курс сохраняется', () => {
    const router = makeRouter('follow', 390, 844);
    // Центр (195, 422); касание (295, 522) → угол π/4.
    router.pointerDown({ ...touch(1, 295, 522), target: 'field' });
    expect(router.steering).toBe(true);
    expect(router.resolveAngle(0)).toBeCloseTo(Math.PI / 4, 9);
    expect(router.followIndicator.active).toBe(true);
    expect(router.followIndicator.remaining).toBeCloseTo(FOLLOW_TAP_INDICATOR_SECONDS, 9);
    expect(router.joystick.active).toBe(false);

    router.pointerUp(1);
    expect(router.steering).toBe(true);
    expect(router.resolveAngle(0)).toBeCloseTo(Math.PI / 4, 9);
    expect(router.followIndicator.active).toBe(true);

    router.update(FOLLOW_TAP_INDICATOR_SECONDS / 2);
    expect(router.followIndicator.active).toBe(true);
    expect(router.followIndicator.progress).toBeCloseTo(0.5, 6);
    router.update(FOLLOW_TAP_INDICATOR_SECONDS / 2);
    expect(router.followIndicator.active).toBe(false);
    expect(router.resolveAngle(0)).toBeCloseTo(Math.PI / 4, 9);
  });

  it('ведение пальцем обновляет курс и индикатор; центр экрана — мёртвая зона', () => {
    const router = makeRouter('follow', 400, 800); // центр (200, 400)
    router.pointerDown({ ...touch(3, 300, 400), target: 'field' });
    expect(router.resolveAngle(0)).toBeCloseTo(0, 9);
    router.pointerMove({ pointerId: 3, x: 200, y: 500 });
    expect(router.resolveAngle(0)).toBeCloseTo(Math.PI / 2, 9);
    router.update(0.2);
    expect(router.followIndicator.progress).toBeLessThan(1);
    router.pointerMove({ pointerId: 3, x: 100, y: 400 });
    expect(router.resolveAngle(0)).toBeCloseTo(Math.PI, 9);
    expect(router.followIndicator.progress).toBeCloseTo(1, 6);
    expect(router.followIndicator.x).toBe(100);

    router.pointerMove({ pointerId: 3, x: 202, y: 401 });
    // Внутри мёртвой зоны у центра курс не меняется.
    expect(router.resolveAngle(0)).toBeCloseTo(Math.PI, 9);
    router.pointerUp(3);
    expect(router.steering).toBe(true);
    expect(router.resolveAngle(0)).toBeCloseTo(Math.PI, 9);
  });

  it('второй палец и BOOST в follow не сбивают курс', () => {
    const router = makeRouter('follow', 400, 800);
    router.pointerDown({ ...touch(1, 300, 300), target: 'field' }); // -45°
    const angle = router.resolveAngle(0);
    expect(angle).toBeCloseTo(-Math.PI / 4, 9);

    router.pointerDown({ ...touch(2, 100, 600), target: 'field' });
    expect(router.getPointerRole(2)).toBe('boost');
    expect(router.boost).toBe(true);
    router.pointerMove({ pointerId: 2, x: 350, y: 100 });
    expect(router.resolveAngle(0)).toBeCloseTo(angle, 9);

    router.pointerDown({ ...touch(4, 360, 760), target: 'boost' });
    expect(router.boost).toBe(true);
    router.pointerUp(4);
    expect(router.boost).toBe(true);
    router.pointerUp(2);
    expect(router.boost).toBe(false);
    expect(router.resolveAngle(0)).toBeCloseTo(angle, 9);

    router.pointerUp(1);
    expect(router.resolveAngle(0)).toBeCloseTo(angle, 9);
  });
});

describe('PointerRouter: отмена, blur, повтор pointerId, смена режима', () => {
  it('cancel и lostpointercapture очищают только свой pointerId', () => {
    const router = makeRouter();
    router.pointerDown({ ...touch(1, 100, 600), target: 'field' });
    router.pointerMove({ pointerId: 1, x: 150, y: 600 });
    router.pointerDown({ ...touch(2, 300, 500), target: 'field' });
    expect(router.boost).toBe(true);

    router.pointerCancel(2);
    expect(router.boost).toBe(false);
    expect(router.steering).toBe(true);
    expect(router.joystick.active).toBe(true);
    expect(router.getPointerRole(1)).toBe('steer');
    expect(router.getPointerRole(2)).toBeNull();

    router.pointerDown({ ...touch(3, 330, 700), target: 'boost' });
    expect(router.boost).toBe(true);
    router.lostPointerCapture(1);
    expect(router.steering).toBe(false);
    expect(router.joystick.active).toBe(false);
    expect(router.boost).toBe(true);
    expect(router.getPointerRole(1)).toBeNull();
    expect(router.getPointerRole(3)).toBe('boost');
    router.pointerUp(3);
    expect(router.boost).toBe(false);
  });

  it('blur очищает все указатели, джойстик, буст, индикатор и курс', () => {
    const router = makeRouter('follow', 400, 800);
    router.pointerDown({ ...touch(1, 300, 400), target: 'field' });
    router.pointerDown({ ...touch(2, 320, 500), target: 'boost' });
    router.pointerDown({ ...touch(3, 10, 10), target: 'ui' });
    expect(router.steering).toBe(true);
    expect(router.boost).toBe(true);
    expect(router.followIndicator.active).toBe(true);

    router.blur();
    expect(router.activePointers).toBe(0);
    expect(router.steering).toBe(false);
    expect(router.boost).toBe(false);
    expect(router.followIndicator.active).toBe(false);
    expect(router.resolveAngle(0.77)).toBe(0.77);
    expect(router.getPointerRole(1)).toBeNull();
  });

  it('повторное использование pointerId безопасно', () => {
    const router = makeRouter();
    router.pointerDown({ ...touch(7, 100, 500), target: 'field' });
    router.pointerMove({ pointerId: 7, x: 140, y: 500 });
    expect(router.steering).toBe(true);

    // Новый pointerdown с тем же id без pointerup: старая роль снимается.
    router.pointerDown({ ...touch(7, 250, 300), target: 'boost' });
    expect(router.getPointerRole(7)).toBe('boost');
    expect(router.boost).toBe(true);
    expect(router.steering).toBe(false);
    expect(router.joystick.active).toBe(false);
    expect(router.activePointers).toBe(1);

    router.pointerUp(7);
    expect(router.activePointers).toBe(0);
    router.pointerDown({ ...touch(7, 90, 520), target: 'field' });
    router.pointerMove({ pointerId: 7, x: 90, y: 470 });
    expect(router.steering).toBe(true);
    expect(router.resolveAngle(0)).toBeCloseTo(-Math.PI / 2, 9);
    expect(router.resolveAngle(0)).not.toBeCloseTo(0, 3);
  });

  it('смена режима на лету сбрасывает старое состояние, повтор того же режима — нет', () => {
    const router = makeRouter('joystick', 400, 800);
    router.pointerDown({ ...touch(1, 100, 600), target: 'field' });
    router.pointerMove({ pointerId: 1, x: 140, y: 600 });
    expect(router.steering).toBe(true);

    router.setMode('follow');
    expect(router.mode).toBe('follow');
    expect(router.steering).toBe(false);
    expect(router.joystick.active).toBe(false);
    expect(router.activePointers).toBe(0);

    router.pointerDown({ ...touch(2, 300, 400), target: 'field' });
    expect(router.steering).toBe(true);
    expect(router.resolveAngle(0)).toBeCloseTo(0, 9);

    router.setMode('follow');
    expect(router.steering).toBe(true);
    expect(router.followIndicator.active).toBe(true);

    router.setMode('joystick');
    expect(router.steering).toBe(false);
    expect(router.resolveAngle(0.3)).toBe(0.3);
    expect(router.followIndicator.active).toBe(false);
  });
});

describe('PointerRouter: ПК-мышь и двойной тап', () => {
  it('mouse-ввод ПК: поле игнорируется, кнопка BOOST работает и не ломает touch-джойстик', () => {
    const router = makeRouter();
    router.pointerDown({ ...mouse(1, 200, 400), target: 'field' });
    router.pointerMove({ pointerId: 1, x: 260, y: 400 });
    expect(router.joystick.active).toBe(false);
    expect(router.steering).toBe(false);
    expect(router.boost).toBe(false);
    expect(router.activePointers).toBe(0);

    router.pointerDown({ ...touch(2, 100, 600), target: 'field' });
    router.pointerMove({ pointerId: 2, x: 140, y: 600 });
    const angle = router.resolveAngle(0);
    router.pointerDown({ ...mouse(3, 350, 720), target: 'boost' });
    expect(router.boost).toBe(true);
    expect(router.resolveAngle(0)).toBeCloseTo(angle, 9);
    expect(router.joystick.originX).toBe(100);
    router.pointerMove({ pointerId: 3, x: 10, y: 10 });
    expect(router.resolveAngle(0)).toBeCloseTo(angle, 9);
    router.pointerUp(3);
    expect(router.boost).toBe(false);
    expect(router.steering).toBe(true);
    expect(router.joystick.active).toBe(true);
  });

  it('двойной тап по полю даёт краткий буст, затем гаснет; редкие/далёкие тапы не срабатывают', () => {
    const router = makeRouter();
    router.pointerDown({ ...touch(1, 100, 500), target: 'field' });
    router.pointerUp(1);
    router.update(0.1);
    router.pointerDown({ ...touch(2, 120, 500), target: 'field' });
    expect(router.boost).toBe(true);
    router.pointerUp(2);
    router.update(DOUBLE_TAP_BOOST_SECONDS + 0.01);
    expect(router.boost).toBe(false);

    // Слишком далеко — не двойной тап.
    router.pointerDown({ ...touch(3, 100, 500), target: 'field' });
    router.pointerUp(3);
    router.update(0.1);
    router.pointerDown({
      ...touch(4, 100 + DOUBLE_TAP_DISTANCE + 10, 500),
      target: 'field',
    });
    expect(router.boost).toBe(false);
    router.pointerUp(4);

    // Слишком долго — не двойной тап.
    router.update(DOUBLE_TAP_WINDOW + 0.05);
    router.pointerDown({ ...touch(5, 100, 500), target: 'field' });
    router.pointerUp(5);
    router.update(0.05);
    router.pointerDown({ ...touch(6, 100, 500), target: 'field' });
    expect(router.boost).toBe(true);
    router.pointerUp(6);
  });

  it('update игнорирует NaN/отрицательное dt и корректно считает таймеры', () => {
    const router = makeRouter('follow', 390, 844);
    router.pointerDown({ ...touch(1, 300, 422), target: 'field' });
    router.pointerUp(1);
    router.update(Number.NaN);
    router.update(-5);
    expect(router.followIndicator.remaining).toBeCloseTo(FOLLOW_TAP_INDICATOR_SECONDS, 9);
    router.update(0.1);
    expect(router.followIndicator.remaining).toBeCloseTo(FOLLOW_TAP_INDICATOR_SECONDS - 0.1, 6);
  });
});
