# CI/CD этапа 6В — `.github/workflows/release.yml`

Документ описывает GitHub Actions workflow релиза Snake Arena 1.1.0: триггеры,
права, jobs, артефакты, секреты, ручной запуск и действия при отсутствии
локальной авторизации. Сам workflow лежит в `.github/workflows/release.yml`
и проверяется статически командой `npm run verify:workflow` (78 проверок) и
тестом `tests/release/workflow.test.ts`.

## 1. Триггеры, права и concurrency

```yaml
on:
  push:
    tags:
      - 'v*'
  workflow_dispatch:

permissions:
  contents: write   # GitHub Release + загрузка ассетов
  pages: write      # деплой GitHub Pages
  id-token: write   # OIDC для deploy-pages

concurrency:
  group: pages
  cancel-in-progress: false
```

- `push` тега вида `v*` (например `v1.1.0`) запускает полный релиз, включая
  создание GitHub Release с APK.
- `workflow_dispatch` запускает тот же workflow вручную (без Release, так как
  `github.ref` не тег) — например, для публикации Pages/проверки сборки.
- `concurrency.group: pages` с `cancel-in-progress: false` не даёт двум
  деплоям Pages пересекаться и не отменяет уже идущий деплой.

## 2. Jobs

### `web` (`ubuntu-latest`) — тесты, OTA, E2E, Pages

Шаги по порядку:

1. `actions/checkout@v4`.
2. `actions/setup-node@v4`: `node-version: '22'`, `cache: npm`.
3. `npm ci`.
4. `npm run typecheck`.
5. `npm run build`.
6. `npm run test:run` — **после** `build`, поэтому dist-тесты выполняются, а не
   пропускаются (в 1.1.0 — 97 файлов, 849 тестов; исторически 7Б — 92 файла, 793 теста).
7. `npm run verify:dist` — проверка артефактов, включая (при наличии)
   `android/app/src/main/assets/public` на отсутствие `emblem-source`/
   `art-source`/`release`.
8. `node scripts/generate-manifest.mjs --out dist/manifest.json` — версия берётся
   из `package.json`, `url` = `https://lbb4000-dotcom.github.io/snake-arena/dist.zip`.
9. `cd dist && zip -r ../dist.zip .` — архив содержимого `dist/`, `index.html`
   строго в корне.
10. `unzip -l dist.zip index.html` и `unzip -l dist.zip manifest.json` — проверка
    корня архива (при отсутствии файла `unzip -l` возвращает exit 11).
11. `cp dist.zip dist/dist.zip` — чтобы `dist.zip` попал в корень GitHub Pages
    рядом со статикой `dist/` (URL OTA `.../snake-arena/dist.zip`).
12. `npm run e2e` — headless Chrome на runner (9 сценариев, 196 проверок).
13. `actions/upload-pages-artifact@v3` с `path: dist` (статика + `manifest.json`
    + `dist.zip`).

### `deploy` (`ubuntu-latest`) — GitHub Pages

- `needs: web`;
- `environment: { name: github-pages, url: ... }`;
- `actions/deploy-pages@v4` (id шага `deployment`).

### `android` (`ubuntu-latest`) — облачная сборка APK и Release

Шаги:

1. `actions/checkout@v4`.
2. `actions/setup-node@v4`: Node 22, `cache: npm`.
3. `actions/setup-java@v4`: `distribution: temurin`, `java-version: '21'`.
4. `Android SDK (предустановлен на раннере)` — шаг `run` без
   `android-actions/setup-android`/`sdkmanager tools`: выбирает
   `SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-/usr/local/lib/android/sdk}}"`,
   проверяет `test -d "$SDK"`, `platforms/android-35` и `build-tools` (при
   отсутствии — понятная ошибка и exit 1), экспортирует `ANDROID_HOME` и
   `ANDROID_SDK_ROOT` через `$GITHUB_ENV` и печатает списки `platforms`/
   `build-tools`. Причина замены: в первом облачном запуске `v1.0.0`
   `setup-android@v3` вызывал `sdkmanager tools` и падал с
   `Failed to find package 'tools'`, из-за чего APK и GitHub Release не
   создавались.
5. `npm ci`.
6. `npm run build`.
7. `npx cap sync android` — копирует `dist/` и плагины в Android-проект.
8. `cd android && ./gradlew assembleDebug --no-daemon` — сборка debug-APK.
9. `actions/upload-artifact@v4`:
   - `if: always()` — артефакт загружается всегда (если APK не создан, будет
     предупреждение `if-no-files-found: warn`, job не падает повторно);
   - `name: snake-arena-debug-apk`;
   - `path: android/app/build/outputs/apk/debug/app-debug.apk`.
10. `softprops/action-gh-release@v2` при `startsWith(github.ref, 'refs/tags/v')`
    и успешной сборке: `files` — `app-debug.apk`, `body` — краткий changelog
    релиза, `generate_release_notes: true`, токен — только
    `${{ secrets.GITHUB_TOKEN }}`.

## 3. Артефакты и секреты

| Артефакт | Где | Содержимое |
| --- | --- | --- |
| GitHub Pages artifact `github-pages` | job `web` → `deploy` | `dist/` (статика, `manifest.json`, `dist.zip`) |
| `snake-arena-debug-apk` | Actions → Artifacts (всегда) | `app-debug.apk` (debug, JDK 21 / Android SDK) |
| GitHub Release (`v*`) | Releases | `app-debug.apk` + changelog/описание |

- В файле нет захардкоженных токенов/паролей: единственная ссылка на секрет —
  `${{ secrets.GITHUB_TOKEN }}` (штатный токен GitHub Actions с правами из
  `permissions`). Дополнительные secrets/repository secrets не требуются.
- Проверка секретов входит в `verify:workflow` и `tests/release/workflow.test.ts`
  (шаблоны `ghp_`, `github_pat_`, `gho_`, `ghs_`, приватные ключи, пароли).
- Если репозиторий ещё не настроен на Pages: владельцу нужно в
  Settings → Pages выбрать источник **GitHub Actions** (одноразово).

## 4. Ручной запуск

- Веб-интерфейс: Actions → **Release** → **Run workflow** → ветка `main` →
  **Run workflow**.
- CLI (после авторизации `gh`): `gh workflow run release.yml --ref main`.
- При `workflow_dispatch` создаётся Pages-деплой и APK-артефакт; GitHub Release
  не создаётся (условие `startsWith(github.ref, 'refs/tags/v')` ложно).

## 5. Локальная проверка workflow

```bash
npm run verify:workflow
npx vitest run tests/release
```

`verify-workflow.mjs` парсит YAML библиотекой `yaml`, проверяет триггеры,
permissions, concurrency, jobs, шаги сборки/zip/Python-независимый `unzip -l`,
Pages, APK, Release, отсутствие захардкоженных секретов, то, что workflow не
игнорируется `.gitignore`, порядок `typecheck → build → test:run →
verify:dist`, наличие SDK-шага с `ANDROID_HOME`/`ANDROID_SDK_ROOT` до сборки
APK и отсутствие `setup-android`/`sdkmanager tools` (78 проверок). При
нарушении — `[FAIL]` и exit 1. В тестах дополнительно проверяются негативные
случаи (права, триггеры, Release, `if: always()`, запрещённые
`setup-android`/`sdkmanager tools`, отсутствие SDK-шага, токен, битый YAML,
перепутанный порядок build/test:run).

## 6. Первый облачный запуск и патч 1.0.1

- Запуск `v1.0.0` (run 49672062678): `web` — успех; `deploy` — блокировка
  Pages environment (разрешён только `main`), исправлено настройками
  репозитория через API: добавлена tag-политика `v*`, код не менялся;
  `android` — падение на шаге `android-actions/setup-android@v3`
  (`sdkmanager tools` → `Warning: Failed to find package 'tools'`, exit 1),
  поэтому APK не собрался и GitHub Release не создался.
- В `1.0.1` шаг заменён на проверку предустановленного Android SDK раннера
  (`/usr/local/lib/android/sdk`, `ANDROID_HOME`/`ANDROID_SDK_ROOT`); прочие
  шаги `android` (Node 22, JDK 21 Temurin, `npm ci`, `build`, `cap sync`,
  `./gradlew assembleDebug --no-daemon`, `upload-artifact` с `if: always()`,
  GitHub Release на тег `v*` с APK) сохранены.
- Патч-релиз `v1.0.1` исправил Android SDK-шаг; последующий финальный релиз
  `1.1.0` (этап 7А/7Б/7В/7Г) подготовлен локальным коммитом
  `chore(release): v1.1.0 — версия, CHANGELOG/README, гейты` на ветке `main`.
  Workflow в `1.1.0` не менялся: job `android` уже использует
  предустановленный SDK раннера (подтверждено `npm run verify:workflow` —
  78 проверок, exit 0). Локальные гейты `1.1.0`: `typecheck` exit 0,
  `test:run` — 97 файлов / 849 тестов, `build` и `verify:dist` exit 0,
  `verify:workflow` — 78 проверок, `e2e` — 9/9 / 196 проверок,
  `e2e:stress` — 20/20; `npx cap sync android` — exit 0.
- Аннотированный тег `v1.1.0` и пуш выполняет владелец/руководитель после
  ревью:

```bash
git remote -v
git push -u origin main && git push origin v1.1.0
```

После пуша тега `v1.1.0` workflow запустится автоматически: `web` → `deploy`,
параллельно `android` → артефакт APK и GitHub Release. Результаты смотреть в
Actions, артефактах и на
`https://lbb4000-dotcom.github.io/snake-arena/manifest.json` (ожидается
`version/currentVersion = 1.1.0`, `minNativeVersion = 1.0.1`, `url` =
`https://lbb4000-dotcom.github.io/snake-arena/dist.zip`) /
`https://lbb4000-dotcom.github.io/snake-arena/dist.zip`. До пуша облачная
сборка 1.1.0 и публикация Pages не проверены.
