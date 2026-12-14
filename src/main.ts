/** Точка входа: полноэкранная арена этапа 4А. */
import './style.css';
import { startApp } from './render/app';

const root = document.querySelector<HTMLDivElement>('#app');
if (root === null) {
  throw new Error('Snake Arena: не найден контейнер #app');
}

try {
  startApp(root);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error('[snake-arena] запуск не удался:', error);
  root.classList.add('game-error');
  root.textContent = `Не удалось запустить арену: ${message}`;
}
