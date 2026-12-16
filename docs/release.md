# Чек-лист релиза Snake Arena 1.0.1

Документ фиксирует порядок выпуска версии, локальные ворота качества и
действия владельца после авторизации. Workflow описан в `docs/ci-cd.md`.
Первый облачный запуск `v1.0.0` (run 49672062678): `web` — успех, `deploy` —
блокировка Pages environment (исправлено настройками репозитория: tag-политика
`v*`), `android` — падение `setup-android@v3` на `sdkmanager tools`
(исправлено в `1.0.1`).

## 1. Перед релизом (локально)

- [ ] Ветка `main`, рабочее дерево чистое (`git status` пуст).
- [ ] Версия согласована:
  - `package.json`/`package-lock.json` → `"version": "1.0.1"`;
  - `src/version.ts` → `APP_VERSION = '1.0.1'`;
  - `android/app/build.gradle` → `versionName "1.0.1"`, `versionCode 2`;
  - `scripts/generate-manifest.mjs` → `minNativeVersion` по умолчанию `1.0.1`
    (переопределяется `--min-native`/`MANIFEST_MIN_NATIVE`).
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

## 2. Release Gate (локальные ворота)

Порядок прогона (после `pkill` зависших headless-Chrome, только headless):

```bash
npm run typecheck
npm run build
npm run verify:dist
npm run test:run       # 70 файлов, 607 тестов (после build, включая dist-тесты)
npm run verify:workflow
npm run e2e            # 9/9 сценариев, 164 проверки
npm run e2e:stress     # 20/20 проверок
```

Ожидаемые результаты фиксируются в `reports/stage6c/RELEASE-GATE-FINAL.md` и
`reports/stage6c/RELEASE-GATE-FINAL.json` (в клоне `reports/` в `.gitignore`;
копия — в `reports/snake-arena/stage6/6c/` рабочей папки DSH_Work).

- [ ] `build` — exit 0, `dist/` собран.
- [ ] `verify:dist` — exit 0, эмблема WebP < 120 КБ, нет `art-source`/`release`; при наличии `android/app/src/main/assets/public` — нет утечек `emblem-source`/`art-source`/`release`.
- [ ] `typecheck` — exit 0.
- [ ] `test:run` — все тесты passed (70 файлов, 607 тестов, включая dist-тесты после сборки).
- [ ] `verify:workflow` — exit 0, 78 проверок.
- [ ] `e2e` — exit 0, 9/9, 164 проверки.
- [ ] `e2e:stress` — exit 0, 20/20 проверок, отчёт `reports/stage5c2/`.

## 3. Коммиты и тег

Коммиты этапа 6В (исторически, порядок):

1. `fix(native): сброс debug-неуязвимости` — NIT этапа 5 (сохранение и
   восстановление `invulnUntil` при `setPlayerInvulnerable`, только `?e2e=1`).
2. `ci: GitHub Actions Pages + APK + Release` — workflow, генератор манифеста,
   валидатор workflow, тесты, devDependency `yaml`.
3. `docs: финальный README и релиз-док` — README, `docs/ci-cd.md`,
   `docs/release.md`, актуализация docs.
4. `chore(release): v1.0.0` — финальная релизная правка (CHANGELOG/README при
   необходимости).

Патч-релиз `1.0.1` — один коммит `fix(ci): Android SDK раннера и версия 1.0.1`.
Тег на этом коммите создаёт руководитель/владелец после ревью:

```bash
git tag -a v1.0.1 -m "Snake Arena 1.0.1"
git rev-parse v1.0.1^{commit}   # должен совпасть с HEAD
```

## 4. Пуш (только владелец, после ревью)

Исполнитель не выполняет пуш и не создаёт тег. Владелец/руководитель после
ревью коммита `1.0.1` и настройки доступа:

```bash
git remote -v
git push -u origin main
git push origin v1.0.1
```

## 5. После пуша тега

- [ ] Actions → workflow **Release** для `v1.0.1` зелёный (для `v1.0.0` run
      49672062678: `web` — успех, `deploy` — исправлено tag-политикой Pages,
      `android` — падал на `setup-android@v3`, исправлено в `1.0.1`).
- [ ] Job `web`: все шаги, включая `npm run e2e`, `unzip -l` и загрузку Pages
      artifact.
- [ ] Job `deploy`: успешный деплой `github-pages` на тег `v*`.
- [ ] `https://lbb4000-dotcom.github.io/snake-arena/index.html` открывается.
- [ ] `https://lbb4000-dotcom.github.io/snake-arena/manifest.json` проходит
      `parseUpdateManifest`, `url` =
      `https://lbb4000-dotcom.github.io/snake-arena/dist.zip`,
      `version = 1.0.1`.
- [ ] `dist.zip` скачивается, `unzip -l dist.zip` показывает `index.html` в
      корне.
- [ ] Job `android`: шаг `Android SDK (предустановлен на раннере)` прошёл без
      `sdkmanager tools`, `assembleDebug` собрал APK.
- [ ] Actions → Artifacts: `snake-arena-debug-apk` с `app-debug.apk`.
- [ ] Releases → `v1.0.1`: APK прикреплён, changelog на месте.
- [ ] Установить APK на реальное Android-устройство, проверить запуск, OTA
      (проверка `manifest.json`, скачивание/установка/откат при следующем
      релизе), кнопку «Назад» и Haptics.
- [ ] Проверить на устройстве реальный FPS/GPU (headless-стресс — не эталон).

## 6. Выпуск следующей версии (OTA)

1. Поднять версию в `package.json` (и при необходимости `src/version.ts`,
   `android/app/build.gradle`; при нативной несовместимости — поднять
   `minNativeVersion`, по умолчанию в генераторе `1.0.1` — первый рабочий APK).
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
