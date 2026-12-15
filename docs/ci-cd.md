# CI/CD этапа 6В — `.github/workflows/release.yml`

Документ описывает GitHub Actions workflow релиза Snake Arena 1.0.0: триггеры,
права, jobs, артефакты, секреты, ручной запуск и действия при отсутствии
локальной авторизации. Сам workflow лежит в `.github/workflows/release.yml`
и проверяется статически командой `npm run verify:workflow` (74 проверки) и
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

- `push` тега вида `v*` (например `v1.0.0`) запускает полный релиз, включая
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
   пропускаются (всего 70 файлов, 607 тестов).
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
12. `npm run e2e` — headless Chrome на runner (9 сценариев, 164 проверки).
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
4. `android-actions/setup-android@v3` — Android command-line tools и лицензии.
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
игнорируется `.gitignore`, и порядок `typecheck → build → test:run →
verify:dist` (74 проверки). При нарушении — `[FAIL]` и exit 1. В тестах
дополнительно проверяются негативные случаи (права, триггеры, Release,
`if: always()`, токен, битый YAML, перепутанный порядок build/test:run).

## 6. Если авторизации нет

На машине исполнителя `gh` отсутствует, `ssh -T git@github.com` возвращает
`Permission denied (publickey)`, HTTPS-пуш без авторизации невозможен. В этом
случае:

- не чинить и не обходить авторизацию, не запрашивать пароли/токены в чате;
- оставить чистый локальный коммит на ветке `main`, remote `origin` =
  `https://github.com/lbb4000-dotcom/snake-arena.git`, аннотированный тег
  `v1.0.0`;
- владелец после авторизации (`gh auth login` или SSH-ключ + смена URL)
  выполняет:

```bash
git remote -v
git push -u origin main
git push origin v1.0.0
```

После пуша тега `v1.0.0` workflow запустится автоматически: `web` → `deploy`,
параллельно `android` → артефакт APK и GitHub Release. Результаты смотреть в
Actions, артефактах и на
`https://lbb4000-dotcom.github.io/snake-arena/manifest.json` /
`https://lbb4000-dotcom.github.io/snake-arena/dist.zip`.
