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

### Исправления Release Gate (этап 6)

- **B-1:** Back на экране результатов Blitz (`world.finished`) и терминальных
  фазах кампании (`victory`/`defeat`/`complete`) ведёт в главное меню через
  `goToMenu()`, а не открывает паузу; добавлены `hasRunResults`/
  `resolveBackScreen` и интеграционный тест контроллера с реальным `World`.
- **N-1:** `minNativeVersion` сравнивается с версией нативного APK из
  `current().native` (адаптер `nativeVersion()`, `UpdateService.nativeVersion()`),
  а не с версией веб-бандла; fallback в браузере/при ошибке — `APP_VERSION`.
- **H-1:** асинхронный нативный Haptics (`impact`/`vibrate`) возвращает
  `Promise<boolean>`; reject/`false` откатывается на `navigator.vibrate`
  (если вибрация включена). Добавлен тест моста с отклоняющим плагином.
- **O-1:** терминальные `set()`/`reset()` @capgo/capacitor-updater 7.53.0
  вызываются без ожидания Promise; `reload()` после `set` убран. Сервис
  возвращает статус `applying`; `set`/`reset`, не разрешающиеся никогда,
  не вешают операции (тесты с фейками).
- **D-1/NIT:** актуализированы docs/README/аудио- и Android-разделы;
  `workflow` выполняет `typecheck → build → test:run → verify:dist`, чтобы
  dist-тесты не пропускались; `verify-dist` проверяет (если существует)
  `android/app/src/main/assets/public` на `emblem-source`/`art-source`/
  `release`; `verify-workflow` — 74 проверки; полный прогон — 70 файлов,
  607 тестов, E2E 9/9 (164), стресс 20/20. Версия остаётся `1.0.0`.
