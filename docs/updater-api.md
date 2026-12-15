# OTA API этапа 6Б — обновления через GitHub Pages

Документ фиксирует OTA-модуль `src/updater/**`, UI обновлений в меню и
настройках, интеграцию `notifyAppReady()` и тихой проверки на старте, а также
E2E-проверку сценария `09-updates`. Этап 6В добавляет GitHub Actions
(`.github/workflows/release.yml`), публикацию `dist.zip`/`manifest.json` на
GitHub Pages, облачную сборку APK и Release Gate (см. `docs/ci-cd.md`,
`docs/release.md`); приложение использует self-hosted
`https://lbb4000-dotcom.github.io/snake-arena/` и `autoUpdate: false`.

Версия приложения приведена к **`1.0.0`** (`package.json`, `package-lock.json`,
`src/version.ts` `APP_VERSION`; Android `versionName` уже `1.0.0`).

## Файлы

| Файл | Назначение |
| --- | --- |
| `src/updater/config.ts` | `GITHUB_PAGES_BASE_URL`, `MANIFEST_URL`, `DIST_ZIP_URL`, `MANIFEST_TIMEOUT_MS = 3500` |
| `src/updater/semver.ts` | строгий SemVer 2.0.0: `parseSemver`, `isValidSemver`, `compareSemver`, `isNewer` |
| `src/updater/manifest.ts` | тип `UpdateManifest`, `parseUpdateManifest`, `isValidHttpsUrl` |
| `src/updater/native.ts` | безопасный адаптер `@capgo/capacitor-updater` + `NativeUpdaterAdapter` |
| `src/updater/service.ts` | `UpdateService`: `check`, `downloadAndApply`, `listBundles`, `rollbackPrevious`, `resetToBuiltin`, `notifyAppReady` |
| `src/updater/state.ts` | чистая машина состояний `UpdateUiMachine` для UI |
| `src/ui/updates.ts` | `UpdatesController` (состояние + сервис), `UpdatesSlot` (меню/настройки), debug-хуки |
| `src/render/app.ts` | создание сервиса/контроллера, `notifyAppReady()` и тихая проверка после первого кадра, `__snakeArenaDebug.updates` |
| `src/ui/menu.ts`, `src/ui/settings.ts` | OTA-слот в меню (видимый сверху) и раздел «Обновления / Версия» в настройках |
| `src/style.css` | стили плашки, прогресса, списка пакетов, пометки «Доступно в приложении» |
| `tests/updater/*.test.ts` | `semver` (8), `manifest` (6), `state` (7), `service` (22), `native` (6), `ui` (20) — 69 тестов |
| `scripts/e2e-cdp.mjs` | сценарий `09-updates`, блокировка `*lbb4000-dotcom.github.io*`, скриншот `reports/stage6b/update-banner.png` |

## 1. Конфигурация (`config.ts`)

```ts
export const GITHUB_PAGES_BASE_URL = 'https://lbb4000-dotcom.github.io/snake-arena/';
export const MANIFEST_URL = `${GITHUB_PAGES_BASE_URL}manifest.json`;
export const DIST_ZIP_URL = `${GITHUB_PAGES_BASE_URL}dist.zip`;
export const MANIFEST_TIMEOUT_MS = 3500;
```

`capacitor.config.ts`: `CapacitorUpdater.autoUpdate: false` (OTA только вручную)
и `CapacitorUpdater.autoDeletePrevious: false` — прошлый пакет не удаляется
после успешного обновления, чтобы работал ручной откат на предыдущую версию.

## 2. SemVer (`semver.ts`)

- Формат: `major.minor.patch` + опциональные `-prerelease` (идентификаторы
  через точку) и `+build` (build при сравнении игнорируется). Пробелы вокруг
  строки, `v`-префикс, ведущие нули (`01.2.3`, `1.0.0-01`), неполные версии
  (`1.2`, `1.2.3.4`) отклоняются.
- `parseSemver(input): Semver | null` — `{ major, minor, patch, prerelease,
  build, raw }`; никогда не бросает.
- `compareSemver(a, b): number | null` — `-1 | 0 | 1`, `null` при некорректной
  версии. Prerelease-приоритеты по SemVer 2.0.0 (`alpha < alpha.1 < alpha.beta
  < beta < beta.2 < beta.11 < rc.1 < релиз`).
- `isNewer(candidate, current): boolean` — `true` только если `candidate`
  строго новее; при ошибке разбора — `false` (безопасный результат).

## 3. Манифест (`manifest.ts`)

```ts
interface UpdateManifest {
  version: string;          // SemVer, версия нового бандла
  currentVersion: string;   // SemVer, базовая версия
  minNativeVersion: string; // SemVer, минимальная нативная версия APK
  date: string;             // ISO 8601 (YYYY-MM-DD или с временем/зоной)
  changelog: string;        // непустая строка, краткий changelog релиза
  url: string;              // абсолютный https-URL на dist.zip (обязателен)
  ios: string;              // непустая строка платформы
  android: string;          // непустая строка платформы
  assets: string[];         // список непустых строк (например ['dist.zip'])
}
```

`parseUpdateManifest(raw: unknown): UpdateManifest | null` принимает объект или
JSON-строку, проверяет все обязательные поля и типы, игнорирует неизвестные
поля, не бросает исключений на `null`/массиве/числе/битом JSON. Отдельно
валидируется `url`: `new URL(...)`, протокол строго `https:`, непустой хост,
без пробелов по краям; `http://`, относительные и `javascript:` ссылки дают
`null`. Поле `url` обязательно (unit-тест на отсутствие/неверный URL).
`isValidHttpsUrl(value)` экспортируется отдельно.

## 4. Нативный адаптер (`native.ts`)

`NativeUpdaterAdapter` — интерфейс для инъекции фейка в unit-тестах:

```ts
interface NativeUpdaterAdapter {
  isSupported(): Promise<boolean>;
  current(): Promise<NativeBundleInfo | null>;
  notifyAppReady(): Promise<boolean>;
  download(url: string, version: string, onProgress?: (percent: number) => void): Promise<NativeBundleInfo | null>;
  set(id: string): Promise<boolean>;
  reload(): Promise<boolean>;
  list(): Promise<NativeBundleInfo[]>;
  reset(): Promise<boolean>;
}
```

`CapacitorUpdaterAdapter` (и синглтон `capacitorUpdaterAdapter`) устроен так:

- `@capacitor/core` и `@capgo/capacitor-updater` подключаются **динамическим
  импортом** лениво и только один раз; перед вызовом плагина проверяется
  `Capacitor.isNativePlatform()`. В браузере/Node/тестах плагин не загружается,
  все методы возвращают безопасный no-op (`false`, `null`, `[]`) без исключений
  и без `console.error`.
- Сигнатуры сверены с `@capgo/capacitor-updater@7.53.0`
  (`dist/esm/definitions.d.ts`): `notifyAppReady(): Promise<AppReadyResult>`,
  `download({ url, version }): Promise<BundleInfo>`,
  `set({ id }): Promise<void>`, `reload(): Promise<void>`,
  `list(): Promise<{ bundles: BundleInfo[] }>`, `reset(): Promise<void>`,
  `current(): Promise<{ bundle, native }>`,
  `addListener('download', (state: DownloadEvent) => void): Promise<PluginListenerHandle>`.
- Прогресс: перед `download(...)` вешается `addListener('download', ...)`,
  из `state.percent` вызывается `onProgress`; слушатель снимается
  (`handle.remove()`) в `finally` и при ошибке подписки; ошибки обработчика
  прогресса не ломают загрузку.
- Ошибки плагина/`addListener` перехватываются и превращаются в `null`/`false`/
  `[]`. Модульные функции-обёртки: `notifyAppReady()`, `download(url, version,
  onProgress?)`, `set(id)`, `reload()`, `list()`, `reset()` — безопасный no-op
  в браузере/тестах.

## 5. Сервис (`service.ts`)

`new UpdateService(options?)`: `adapter` (по умолчанию
`capacitorUpdaterAdapter`), `manifestUrl` (`MANIFEST_URL`), `timeoutMs`
(`3500`), `fetchImpl` (по умолчанию глобальный `fetch` или `null`).

### `check(currentVersion, nativeVersion, opts?)`

1. `fetch(manifestUrl, { signal: AbortSignal.timeout(3500) })` (в opts можно
   переопределить `manifestUrl`, `timeoutMs`, `fetchImpl`); дополнительно
   гонка с таймером на тот же `timeoutMs`, поэтому зависший `fetch`/чтение
   тела не блокируют UI. Таймер очищается в `finally`.
2. Сеть/оффлайн/таймаут/исключение/не-2xx (`!response.ok`) →
   `{ status: 'offline' }` (тихо, без `console.error` и unhandled rejection).
3. Битый JSON или невалидная схема → `{ status: 'invalid' }`.
4. `manifest.version <= currentVersion` (не `isNewer`) → `{ status: 'none' }`.
5. `minNativeVersion > nativeVersion` (или некорректная нативная версия — не
   рискуем) → `{ status: 'blocked', manifest }`.
6. Иначе → `{ status: 'available', manifest }`.

### `downloadAndApply(manifest, onProgress?)`

- В браузере (`adapter.isSupported() === false`) → `{ status: 'unsupported' }`
  без вызова `download`.
- Native: `download(manifest.url, manifest.version, onProgress)` →
  `set(bundle.id)` → `reload()`. Прогресс клампится в `0..100`, округляется,
  дубликаты подряд не повторяются; исключения обработчика прогресса глотаются.
- Успех: `{ status: 'ok', bundleId, version }`.
- Ошибки: `download — null` → `reason: 'download-failed'`; `set === false` →
  `'set-failed'`; `reload === false` → `'reload-failed'`; исключение →
  `{ status: 'error', reason: error.message }`. Наружу не бросает.

### `listBundles()`

`{ status: 'ok', bundles }` на native; `{ status: 'unsupported', bundles: [] }`
в браузере; `{ status: 'error', bundles: [], reason }` при исключении.

### `rollbackPrevious()`

- `isSupported()` → `false` → `{ status: 'unsupported' }`.
- Берёт `list()`, исключает `builtin`, текущий пакет (из `adapter.current()`;
  если `current()` недоступен — последний применённый в этой сессии `id`) и
  статусы `error`/`deleted`/`deleting`/`downloading`; сортирует по `downloaded`
  по убыванию и выбирает самый свежий сохранённый предыдущий пакет.
- Нет кандидата → `{ status: 'error', reason: 'no-previous-bundle' }`.
- `set(id)` → `reload()`; ошибки → `'set-failed'`/`'reload-failed'`;
  успех → `{ status: 'ok', bundleId, version }`.

### `resetToBuiltin()`

`reset()` плагина к базовой версии из APK: `{ status: 'ok' }` /
`{ status: 'unsupported' }` / `{ status: 'error', reason: 'reset-failed' }`.

### `notifyAppReady()`

Вызывается **ровно один раз за запуск** (внутренний флаг): сначала проверяет
`adapter.isSupported()`, в браузере возвращает `false` **не вызывая**
`adapter.notifyAppReady()`; на native вызывает плагин один раз, ошибки
глотает. Повторный вызов возвращает `false`.

## 6. Машина состояний (`state.ts`)

`UpdateUiMachine.current`:

```
idle → checking → none | offline | available(manifest) | blocked(manifest) | error(reason)
available → downloading(percent 0..100) → applying(percent) → error | unsupported
available --«Позже»--> idle (dismissedVersion = manifest.version)
```

- `startCheck()` игнорируется в `checking/downloading/applying`; сбрасывает
  скрытие «Позже».
- `applyCheckResult()`: `available/none/offline/blocked`; `invalid` →
  `error('invalid-manifest')`; скрытая версия после `dismissAvailable()` не
  показывается до следующего `startCheck()`.
- `setProgress()` клампит/округляет `0..100`, игнорирует `NaN` и вызовы вне
  `downloading`; `setApplying()` только из `downloading`.
- `setError()`, `setUnsupported()`, `simulate(manifest)`, `reset()`;
  недопустимые переходы возвращают `false`/игнорируются без исключений.

## 7. UI (`src/ui/updates.ts`, меню, настройки)

`UpdatesController` — единое состояние для обоих слотов (подписки
`subscribe()`), использует `UpdateUiMachine` и `UpdateService`:

- `check()` — тихая/ручная проверка (один параллельный вызов).
- `update()` — `available → downloading(percent) → applying`; прогресс 100%
  переводит в `applying`; `unsupported`/`error` отражаются в состоянии.
- `dismiss()` — «Позже».
- `refreshBundles()` — `listBundles()`; в браузере `support = 'unsupported'`.
- `rollback()` / `reset()` — вызывают сервис, пишут `actionMessage`, в
  браузере дают «Доступно в приложении» без поломки UI.
- `simulate(manifest?)`, `setStatus(kind, payload?)`, `snapshot()` — debug-хуки
  для `?e2e=1` (без сети); принимают частичный манифест и подставляют
  значения по умолчанию (`version: '1.1.0'`, `url: DIST_ZIP_URL`,
  `changelog: 'Улучшения и исправления'`).

Тексты статусов (`describeUpdateState`): idle — «Обновления не проверялись»;
checking — «Проверка обновлений…»; none — «Обновлений нет — установлена
последняя версия»; offline — «Нет сети — обновления недоступны»; available —
«Доступна версия X.Y.Z — changelog»; downloading — «Скачивание обновления…
N%»; applying — «Применение обновления X.Y.Z…»; error — «Не удалось обновить:
reason» (для `invalid-manifest` — «Манифест обновления повреждён»); blocked —
«Требуется версия приложения X или новее»; unsupported — «Доступно в
приложении».

`UpdatesSlot` (класс `.updates-slot`, варианты `menu`/`settings`):

- **Меню** (`.menu-updates` над вкладками, видим на любой вкладке):
  заголовок «Обновления», `Версия 1.0.0`, `.updates-slot-status`, кнопка
  `.updates-slot-button` «Проверить обновления», плашка `.updates-banner` с
  `.updates-banner-text`, полосой `.updates-progress` (`width: N%`, метка
  `N%`) и кнопками «Обновить» (`.updates-update-button`) / «Позже»
  (`.updates-later-button`). В `available` плашка показывает «Доступна версия
  X.Y.Z — changelog»; «Позже» скрывает её до следующей проверки/сессии.
- **Настройки** (`section.settings-section-updates`, заголовок
  «Обновления / Версия»): версия, статус, кнопка проверки, плашка/прогресс,
  пометка `.updates-native-note` «Доступно в приложении» в браузере/без
  нативного updater, список `.updates-bundles` (элементы `.updates-bundle` с
  версией и статусом, для `builtin` — «· базовая»), кнопки
  `.updates-rollback-button` «Откатиться на предыдущую версию» и
  `.updates-reset-button` «Сбросить к базовой версии из APK», строка
  `.updates-action-status`. В браузере кнопки `disabled`, список показывает
  «Список пакетов доступен в приложении»; при открытии настроек вызывается
  `refreshBundles()`. Слоты меню и настроек делят один контроллер, поэтому
  «Позже»/результаты проверки синхронны в обоих.

### Интеграция в `app.ts`

- Создаются `UpdateService` и `UpdatesController` (версии `APP_VERSION = 1.0.0`).
- После успешной инициализации, `loop.start()`, открытия стартового экрана и
  `splash.markReady()` через `requestAnimationFrame` (после первого кадра,
  внутри `try/catch`) вызывается `updateService.notifyAppReady()` (ровно один
  раз, в браузере no-op) и затем тихая `updatesController.check()`. Ошибки не
  блокируют запуск и не создают unhandled rejection.
- В `window.__snakeArenaDebug` (только `?e2e=1`) добавлено поле `updates`:
  `simulate(manifest?)`, `setStatus(kind, payload?)`, `status()` (снимок
  `{kind, percent, version, changelog, reason, support, listStatus, bundles,
  actionMessage}`), `check()`.
- `state().updateSlot` по-прежнему возвращает `{present, visible, buttonText,
  status, version}` видимого слота (теперь `Версия 1.0.0`).

## 8. Оффлайн и ошибки

- Единственный сетевой запрос приложения — `fetch(manifest.json)` из
  `UpdateService.check` с таймаутом 3.5 с; `download` в браузере не вызывается
  (сразу `unsupported`).
- Оффлайн/таймаут/битый манифест → тихие состояния (`offline` / `error` без
  стеков), никаких `console.error`, unhandled rejection или блокировки splash;
  в меню/настройках — понятный русский статус.
- В unit-тестах реальные запросы к github.io не выполняются: `fetchImpl`
  подменяется фейком (включая зависающий fetch с коротким таймаутом и
  AbortSignal), нативный адаптер — фейком или загрузчиком модулей.

## 9. E2E (`09-updates`)

Харнесс `scripts/e2e-cdp.mjs`:

- В `main()` включается `Network.enable` и `Network.setBlockedURLs` для
  `*lbb4000-dotcom.github.io*`; скрипт `Page.addScriptToEvaluateOnNewDocument`
  дополнительно ведёт `window.__e2eFetches` (обёртка над `fetch` только для
  журнала) — в сценарии проверяется, что единственные внешние вызовы — три
  `fetch` на `https://lbb4000-dotcom.github.io/snake-arena/manifest.json`.
- Сценарий `09-updates` (портрет 390×844, `?skipSplash=1&e2e=1`):
  меню/настройки содержат OTA-слот; стартовая тихая проверка и ручной клик по
  «Проверить обновления» при заблокированном github.io дают тихий `offline`
  за ≤ 4 с, без uncaught-ошибок/unhandledrejection; проверяются состояния
  `none`/`blocked`/`error`/`offline` через debug-хук; `simulate` показывает
  плашку «Доступна версия 1.1.0 — Новые бонусы и оптимизация» с «Обновить» и
  «Позже», «Позже» скрывает плашку (в обоих слотах, сохраняется при смене
  вкладок); прогресс 42% и `applying` 100%; в настройках виден раздел
  «Обновления / Версия», пометка «Доступно в приложении», список сохранённых
  пакетов и disabled-кнопки отката/сброса, клики по ним ничего не ломают;
  «Обновить» в браузере даёт `unsupported` без сетевых запросов. Скриншот
  `reports/stage6b/update-banner.png` (390×844).
- Unit-тесты этапа 6Б: **69 тестов** в 6 файлах `tests/updater/*` (semver 8,
  manifest 6, state 7, service 22, native 6, UI 20). Всего `npm run test:run`
  — **65 файлов, 562 теста** (493 прежних зелёные).

## 10. Отложено на этап 6В

- `.github/workflows/release.yml` (тег `v*` и `workflow_dispatch`): `npm ci`,
  `typecheck`, `test:run`, `build`, формирование `manifest.json` (с `url`) и
  `dist.zip` (`cd dist && zip -r ../dist.zip .`), деплой на GitHub Pages,
  облачная сборка `app-debug.apk` на `ubuntu-latest` (JDK 17 + Android SDK),
  артефакты/Release.
- Пуш в `lbb4000-dotcom/snake-arena`, публикация релиза, Release Gate.
