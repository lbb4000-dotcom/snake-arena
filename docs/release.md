# Чек-лист релиза Snake Arena 1.1.0

Документ фиксирует порядок выпуска версии `1.1.0` (финальный релиз этапа 7:
7А/7Б/7В/7Г), локальные ворота качества и действия владельца после ревью.
Workflow описан в `docs/ci-cd.md`.

Историческая справка: первый облачный запуск `v1.0.0` (run 49672062678):
`web` — успех, `deploy` — блокировка Pages environment (исправлено
настройками репозитория: tag-политика `v*`), `android` — падение
`android-actions/setup-android@v3` на `sdkmanager tools`
(`Failed to find package 'tools'`). В патч-релизе `1.0.1` шаг заменён на
проверку предустановленного Android SDK раннера
(`ANDROID_HOME`/`ANDROID_SDK_ROOT`, fallback `/usr/local/lib/android/sdk`,
`platforms/android-35` и `build-tools`). В `1.1.0` workflow не менялся:
job `android` уже использует SDK раннера без `setup-android`/`sdkmanager tools`
(подтверждено `npm run verify:workflow` — 78 проверок, exit 0).

## 1. Перед релизом (локально)

- [ ] Ветка `main`, рабочее дерево чистое (`git status` пуст).
- [ ] Версия согласована:
  - `package.json`/`package-lock.json` → `"version": "1.1.0"`;
  - `src/version.ts` → `APP_VERSION = '1.1.0'`;
  - `android/app/build.gradle` → `versionName "1.1.0"`, **`versionCode 3`**.
    Осознанное решение: у `1.0.1` уже был `versionCode 2`, а Android требует
    большего `versionCode` для установки обновления поверх существующего
    приложения; поэтому `versionCode 3` (а не 2).
  - `scripts/generate-manifest.mjs` → `minNativeVersion` по умолчанию
    `1.0.1` (APK `1.0.1` совместим с веб-бандлом `1.1.0`: новых нативных
    плагинов нет, состав `@capacitor/app`, `@capacitor/haptics`,
    `@capgo/capacitor-updater` не менялся; переопределяется
    `--min-native`/`MANIFEST_MIN_NATIVE`).
- [ ] `git remote -v`: `origin` = `https://github.com/lbb4000-dotcom/snake-arena.git`
      (fetch и push).
- [ ] Сезонный конфиг по умолчанию: `activeSeason = 'none'`
      (`src/seasons/config.ts`).
- [ ] В проекте нет секретов/токенов:
      `git grep -nE 'ghp_|github_pat_|gho_|password|api[_-]?key'`.
- [ ] `npm run verify:workflow` — exit 0, 78 проверок.
- [ ] `.github/workflows/release.yml` не игнорируется `.gitignore`
      (правило `/release/` привязано к корню и не затрагивает
      `tests/release` и `.github/`).

## 2. Release Gate (локальные ворота, фактические результаты 1.1.0)

Порядок прогона (после `pkill` зависших headless-Chrome, только headless):

```bash
npm run typecheck
npm run build && npx cap sync android
npm run test:run       # 97 файлов, 849 тестов (после build, включая dist-тесты)
npm run verify:dist
npm run verify:workflow # 78 проверок
npm run e2e            # 9/9 сценариев, 196 проверок
npm run e2e:stress     # 20/20 проверок
```

Фактический прогон 1.1.0 (2026-12-16, клон этапа 7Г):

- [x] `typecheck` — exit 0 (18 с).
- [x] `build` — exit 0 (5 с), `dist/` собран (13 файлов); `npx cap sync android`
      — exit 0, веб-ассеты скопированы в `android/app/src/main/assets/public`
      (15 файлов, без `art-source`/`release`/`emblem-source`), найдены 3
      Capacitor-плагина.
- [x] `test:run` — exit 0: **97 файлов, 849 тестов** (после `build`, включая
      dist-тесты; +1 тест согласования версий в
      `tests/release/manifest.test.ts`).
- [x] `verify:dist` — exit 0: эмблема WebP 66.5 КБ < 120 КБ, нет
      `art-source`/`release`/`emblem-source`, android assets/public проверен.
- [x] `verify:workflow` — exit 0, **78 проверок**.
- [x] `e2e` — exit 0: **9/9 сценариев, 196 проверок** (107.5 с); сценарий 02
      проверяет кликабельную шапку и «Как играть», 05 — «Как играть» из
      паузы, 06 — сундуки/`chest_pity`/прокачку/слияние 3→1, 07 — перки 1 из 3
      и итоги Арены с «В Гараж», 09 — версию 1.1.0 в меню и настройках.
- [x] `e2e:stress` — exit 0: **20/20 проверок** (42.1 с), CPU 4x, 16 акторов,
      700 лута, босс `neon-titan`, Auto-FPS `1→0.72`.

## 3. Коммиты и тег

Текущий релизный коммит `1.1.0`:

```text
chore(release): v1.1.0 — версия, CHANGELOG/README, гейты
```

Исторические коммиты: этап 6В (`fix(native)…`, `ci: GitHub Actions Pages +
APK + Release`, `docs: финальный README и релиз-док`, `chore(release):
v1.0.0`) и патч `1.0.1` (`fix(ci): Android SDK раннера и версия 1.0.1`).
Этапы 7А/7Б/7В закоммичены ранее (`9b47bdb` — HEAD перед релизным коммитом).

Тег на релизном коммите `1.1.0` создаёт руководитель/владелец после ревью:

```bash
git tag -a v1.1.0 -m "Snake Arena 1.1.0"
git rev-parse v1.1.0^{commit}   # должен совпасть с HEAD
```

## 4. Пуш (только владелец, после ревью)

Исполнитель не выполняет пуш и не создаёт тег. Владелец/руководитель после
ревью коммита `1.1.0` и настройки доступа:

```bash
git remote -v
git push -u origin main && git push origin v1.1.0
```

## 5. После пуша тега

- [ ] Actions → workflow **Release** для `v1.1.0` зелёный (3 jobs: `web`,
      `deploy`, `android`).
- [ ] Job `web`: все шаги, включая `npm run typecheck`, `build`, `test:run`
      (97 файлов, 849 тестов), `verify:dist`, генерацию `manifest.json`,
      `dist.zip`, `unzip -l`, `npm run e2e` (9/9, 196), загрузку Pages
      artifact.
- [ ] Job `deploy`: успешный деплой `github-pages` на тег `v*`.
- [ ] Job `android`: шаг `Android SDK (предустановлен на раннере)` прошёл без
      `setup-android`/`sdkmanager tools`, `npx cap sync android` и
      `./gradlew assembleDebug --no-daemon` собрали APK.
- [ ] `https://lbb4000-dotcom.github.io/snake-arena/index.html` открывается.
- [ ] `https://lbb4000-dotcom.github.io/snake-arena/manifest.json` проходит
      `parseUpdateManifest`: `version = 1.1.0`, `currentVersion = 1.1.0`,
      `minNativeVersion = 1.0.1`, `url` =
      `https://lbb4000-dotcom.github.io/snake-arena/dist.zip`.
- [ ] `dist.zip` скачивается, `unzip -l dist.zip` показывает `index.html` и
      `manifest.json` в корне.
- [ ] Actions → Artifacts: `snake-arena-debug-apk` с `app-debug.apk`.
- [ ] Releases → `v1.1.0`: APK прикреплён, changelog на месте.
- [ ] Установить APK на реальное Android-устройство, проверить запуск,
      обновление поверх 1.0.1 (`versionCode 3 > 2`), OTA (проверка
      `manifest.json`, скачивание/установка/откат при следующем релизе),
      кнопку «Назад» и Haptics.
- [ ] Проверить на устройстве реальный FPS/GPU (headless-стресс — не эталон).

## 6. Выпуск следующей версии (OTA)

1. Поднять версию в `package.json` (и при необходимости `src/version.ts`,
   `android/app/build.gradle`; `versionCode` увеличивать на 1 для каждого
   нового APK — у 1.0.1 был 2, у 1.1.0 — 3; при нативной несовместимости —
   поднять `minNativeVersion`, по умолчанию в генераторе `1.0.1` — первый
   рабочий APK).
2. Обновить changelog (аргумент `--changelog` или env `MANIFEST_CHANGELOG`).
3. Закоммитить, поставить тег `vX.Y.Z`, запушить `main` и тег.
4. Workflow соберёт новый `manifest.json`/`dist.zip`, обновит Pages и Release.
5. Приложение увидит `manifest.version > APP_VERSION`, покажет плашку
   «Доступна версия X.Y.Z», скачает `url` и применит пакет.

## 7. Откат

- На устройстве: Настройки → «Обновления / Версия» → «Откатиться на
  предыдущую версию» (`list`/`set`) или «Сбросить к базовой версии из APK»
  (`reset`). `autoDeletePrevious: false` сохраняет прошлый пакет.
- Публикация: перезапустить Pages с предыдущего тега или `workflow_dispatch`
  после отката версии/манифеста; манифест с меньшей версией не будет предложен
  как обновление.
