/** Точка входа: splash, инициализация арены и запуск цикла этапа 4C2. */
import './style.css';
import { startApp } from './render/app';

const root = document.querySelector<HTMLDivElement>('#app');
if (root === null) {
  throw new Error('Snake Arena: не найден контейнер #app');
}

void startApp(root).catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error('[snake-arena] запуск не удался:', error);
  root.classList.add('game-error');
  root.textContent = `Не удалось запустить арену: ${message}`;
});
