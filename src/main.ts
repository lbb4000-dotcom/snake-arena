/**
 * Точка входа приложения. Этап 1: только заглушка статуса,
 * без игрового рендера. Ядро живёт в src/core и не зависит от DOM.
 */
import { Arena, Rng, Snake } from './core/index';

const CORE_VERSION = '0.1.0';

const root = document.querySelector<HTMLDivElement>('#app');
if (root !== null) {
  const box = document.createElement('div');
  box.className = 'status';
  const title = document.createElement('h1');
  title.textContent = 'Snake Arena — ядро готово';
  const subtitle = document.createElement('p');
  subtitle.textContent = `core v${CORE_VERSION} · этап 1 · детерминированная симуляция`;
  box.append(title, subtitle);
  root.append(box);
}

const arena = new Arena();
const rng = new Rng(1);
const spawn = { x: 0, y: 0 };
rng.next();
arena.randomPointInto(rng, spawn);
const snake = new Snake(0, { x: spawn.x, y: spawn.y, angle: 0 });
console.info(
  `Snake Arena core v${CORE_VERSION} — status: ready, arena r=${arena.radius}, snake #${snake.id}, length=${snake.length}px`,
);
