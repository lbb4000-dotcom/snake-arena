/**
 * Точка входа приложения. Этапы 1–2: заглушка статуса без игрового
 * рендера. Ядро и игровой слой не зависят от DOM.
 */
import { Arena, Rng, Snake } from './core/index';
import { World } from './game/index';

const CORE_VERSION = '0.4.0';

const root = document.querySelector<HTMLDivElement>('#app');
if (root !== null) {
  const box = document.createElement('div');
  box.className = 'status';
  const title = document.createElement('h1');
  title.textContent = 'Snake Arena — игровой слой готов';
  const subtitle = document.createElement('p');
  subtitle.textContent = `core+game v${CORE_VERSION} · этап 3Б-2 · кампания, боссы и события`;
  box.append(title, subtitle);
  root.append(box);
}

const arena = new Arena();
const rng = new Rng(1);
const spawn = { x: 0, y: 0 };
rng.next();
arena.randomPointInto(rng, spawn);
const snake = new Snake(0, { x: spawn.x, y: spawn.y, angle: 0 });
const world = new World({ seed: 20261213 });
console.info(
  `Snake Arena core+game v${CORE_VERSION} — status: ready, arena r=${arena.radius}, ` +
    `snake #${snake.id}, length=${snake.length}px, actors=${world.actors.length}, loot=${world.loot.activeCount}`,
);
