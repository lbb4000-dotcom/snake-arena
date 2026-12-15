# Changelog

## 1.0.0 — 2026-12-15

Первый релиз SNAKE ARENA: HYPER EVOLUTION.

### Игра
- Детерминированное ядро 60 Гц, 15 ботов + игрок, 500+ лута, шесть зелий,
  пять живых событий (метеорит, сундук, охота, лихорадка, сжатие).
- Режимы `classic`, `treasure` (Blitz 180 с) и `campaign` (6 уровней, 3 жизни,
  фазы `collect → siren → boss → victory`).
- Шесть боссов: Железный Таран, Токсичная Гидра, Королева Роя,
  Мираж-Фантом, Ледяной Император, Неоновый Титан.
- 11 скинов в 5 рангах (включая Artem Edition), 4 апгрейда гаража, 3 набора
  еды, сохранение v2 с миграциями и идемпотентным `recordRun`.
- Сезоны `none | newyear | spring`, по умолчанию `none`.

### Клиент
- Canvas 2D: Offscreen Sprite Atlas, LOD, Auto-FPS (`1.0 → 0.85 → 0.72`),
  камера с zoom-out, мини-карта, радар, HUD.
- Управление: джойстик и «тык и полёт», BOOST кнопкой/вторым пальцем,
  ПК-ввод; пауза, автопауза, «Заново» без двойных наград.
- Процедурный Web Audio (15 звуков), вибрация/Haptics, splash с эмблемой
  512×512 WebP (< 120 КБ), вкладка «Создатель проекта».
- OTA: `manifest.json` + `dist.zip` на GitHub Pages, SemVer, таймаут 3.5 с,
  плашка обновления, прогресс, откат на предыдущую версию и сброс к APK.

### Android и CI/CD
- Capacitor 7 Android-проект (`com.kuzmin.snakearena`, `versionName 1.0.0`,
  `versionCode 1`), adaptive-иконки с safe-padding, `INTERNET`, кнопка
  «Назад», нативный Haptics.
- `.github/workflows/release.yml`: теги `v*` и `workflow_dispatch`, тесты,
  сборка, `verify:dist`, генерация манифеста, `dist.zip`, E2E, GitHub Pages
  (`web` → `deploy`), облачная сборка `app-debug.apk` (JDK 21 + Android SDK),
  артефакт всегда и GitHub Release с APK на теге.
- Скрипты `scripts/generate-manifest.mjs`, `scripts/verify-workflow.mjs`,
  npm-скрипт `verify:workflow`, devDependency `yaml`.
- NIT этапа 5: `setPlayerInvulnerable(false)` восстанавливает прежний
  `invulnUntil` (только debug-путь `?e2e=1`).
