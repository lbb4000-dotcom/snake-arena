# Android / Capacitor 7 (этап 6А)

Документ фиксирует нативную обвязку этапа 6А: Capacitor 7 Android-проект,
конфигурацию, adaptive-иконки с безопасным отступом, разрешение `INTERNET`,
системную кнопку «Назад», нативный Haptics и честный статус локальной сборки.
OTA-логика (`src/updater/`), UI обновлений и GitHub Actions — этапы 6Б/6В
(оба реализованы; см. `docs/updater-api.md` и `docs/ci-cd.md`); в
`capacitor.config.ts` включён конфиг плагина `CapacitorUpdater` с
`autoUpdate: false` и `autoDeletePrevious: false`.

## 1. Версии и peer-совместимость

| Пакет | Версия | Тип | Peer-зависимости |
| --- | --- | --- | --- |
| `@capacitor/core` | 7.6.11 | dependency | — |
| `@capacitor/app` | 7.1.2 | dependency | `@capacitor/core >=7.0.0` |
| `@capacitor/haptics` | 7.0.5 | dependency | `@capacitor/core >=7.0.0` |
| `@capgo/capacitor-updater` | 7.53.0 | dependency | `@capacitor/core ^7.0.0` |
| `@capacitor/cli` | 7.6.11 | devDependency | — |
| `@capacitor/android` | 7.6.11 | devDependency | `@capacitor/core ^7.6.0` |

Все пакеты — линейка Capacitor 7, последние версии 7.x на момент этапа
(`npm view`). Несовместимых majors нет. `@capacitor/cli` и
`@capacitor/android` — devDependencies, остальные — runtime dependencies
(подключаются приложением на устройстве).

## 2. `capacitor.config.ts`

```ts
import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.kuzmin.snakearena',
  appName: 'Snake Arena',
  webDir: 'dist',
  plugins: {
    CapacitorUpdater: {
      autoUpdate: false,
      autoDeletePrevious: false,
    },
  },
};

export default config;
```

- `autoDeletePrevious: false` добавлен этапом 6Б: прошлый пакет не удаляется
  после успешного обновления, чтобы работал ручной откат на предыдущую версию
  (см. `docs/updater-api.md`).
- `capacitor.config.ts` добавлен в `include` `tsconfig.json` и проверяется
  `npm run typecheck`.
- Поля `CapacitorUpdater` сверены с `@capgo/capacitor-updater@7.53.0`
  (`dist/esm/definitions.d.ts`): `autoUpdate?: boolean | 'off' | ...`;
  `false` эквивалентен `'off'` — автообновления выключены.
- `npm run build && npx cap sync android` копирует `dist/` в
  `android/app/src/main/assets/public/` (index.html, favicon.png,
  icon-192.png, assets/*.js|css|webp), создаёт
  `android/app/src/main/assets/capacitor.config.json` и
  `capacitor.plugins.json`; находит 3 Android-плагина (`@capacitor/app`,
  `@capacitor/haptics`, `@capgo/capacitor-updater`). `art-source/` и
  `release/` в `assets/public` не попадают.

## 3. Android-проект

Создан `npx cap add android` (Capacitor 7.6.11):

- `android/app/build.gradle`: `namespace "com.kuzmin.snakearena"`,
  `applicationId "com.kuzmin.snakearena"`, `versionCode 2`,
  `versionName "1.0.1"`.
- `android/app/src/main/AndroidManifest.xml`: `android:label="@string/app_name"`,
  `android:icon="@mipmap/ic_launcher"`,
  `android:roundIcon="@mipmap/ic_launcher_round"`, активность
  `.MainActivity` (`com.kuzmin.snakearena.MainActivity`, наследник
  `BridgeActivity`), `<uses-permission android:name="android.permission.INTERNET" />`
  (нужно для OTA этапа 6Б).
- `android/app/src/main/res/values/strings.xml`: `app_name` и
  `title_activity_main` = `Snake Arena`, `package_name` =
  `com.kuzmin.snakearena`.
- `.gitignore`: исключены `android/.gradle/`, `android/build/`,
  `android/app/build/`, `android/local.properties`,
  `android/capacitor-cordova-android-plugins/build/`, `release/`, а также
  генерируемые `cap sync` `android/app/src/main/assets/public/`,
  `capacitor.config.json`, `capacitor.plugins.json`, `res/xml/config.xml`;
  сам проект `android/` отслеживается git.

## 4. Иконки с safe-padding

Скрипт `scripts/prepare-android-icons.py` (`npm run assets:icons`, Pillow,
идемпотентен) берёт `art-source/emblem-source.png` (1254×1254, круглая
эмблема диаметром ~1230 px) и пересобирает в
`android/app/src/main/res/`:

- Легаси: `mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher.png` —
  48/72/96/144/192 px (квадратная из исходника) и
  `ic_launcher_round.png` — те же размеры, круглая маска (прозрачные углы).
- Adaptive foreground: `mipmap-*/ic_launcher_foreground.png` — 108dp =
  108/162/216/324/432 px, канва `#050816`, эмблема по центру занимает 64%
  ширины, круглый край с антиалиасингом.
- `mipmap-anydpi-v26/ic_launcher.xml` и `ic_launcher_round.xml`:
  `<background android:drawable="@color/ic_launcher_background" />`,
  `<foreground android:drawable="@mipmap/ic_launcher_foreground" />`.
- `values/ic_launcher_background.xml`: `<color name="ic_launcher_background">#050816</color>`.

Фактические замеры по пикселям (скрипт выполняет assert отступа и диаметра):

| Плотность | Foreground | Эмблема (макс. сторона) | Отступы L / T / R / B |
| --- | --- | --- | --- |
| mdpi | 108×108 | 63.9% канвы | 17.6% / 17.6% / 18.5% / 18.5% |
| hdpi | 162×162 | 64.2% | 17.9% / 17.9% / 17.9% / 18.5% |
| xhdpi | 216×216 | 63.9% | 18.1% / 18.1% / 18.1% / 18.1% |
| xxhdpi | 324×324 | 63.6% | 17.9% / 17.9% / 18.5% / 18.8% |
| xxxhdpi | 432×432 | 63.4% | 18.3% / 18.1% / 18.3% / 18.5% |

Все внешние отступы ≥ 16% (фактически 17.6–18.8%), диаметр эмблемы ≤ 66%
канвы — маски Samsung/Xiaomi/Honor не срезают неоновую рамку. При нарушении
условий скрипт завершается с ошибкой и не сохраняет некорректный слой
(проверка выполняется до записи foreground-файла).

Тест `tests/android/icons.test.ts` (6 тестов): все 5 плотностей иконок,
round и foreground существуют, имеют PNG-сигнатуру и точные размеры
(48/72/96/144/192 и 108/162/216/324/432); XML ссылаются на
`@color/ic_launcher_background` и `@mipmap/ic_launcher_foreground`, фон
`#050816`.

`verify:dist` (`scripts/verify-dist.mjs`) и `tests/assets/dist.test.ts`
дополнительно проверяют отсутствие `art-source/` и `release/` в `dist/`.

## 5. Системная кнопка «Назад» (`@capacitor/app`)

Чистый модуль `src/native/back-button.ts`:

- `resolveBackAction(state)` — маппинг без DOM:

  | Состояние | Действие |
  | --- | --- |
  | открыт оверлей (гараж/настройки) | `closeOverlay` — закрыть оверлей |
  | `screen: 'playing'` | `pause` — `pauseGame()` |
  | `screen: 'paused'` / `'results'` | `showMenu` — закрыть паузу и открыть главное меню |
  | меню на вкладке `garage`/`settings`/`creator` | `gameTab` — вернуться на вкладку «Игра» |
  | меню на корневой вкладке «Игра» без оверлеев | `exit` — `App.minimizeApp()` с fallback на `App.exitApp()` |

- `hasRunResults(world)` и `resolveBackScreen(screen, results)` (B-1):
  результатами считаются Blitz (`mode: 'treasure'` и `world.finished === true`)
  и терминальные фазы кампании `victory`/`defeat`/`complete`; если экран ещё
  `playing`, но забег завершён, `resolveBackScreen` возвращает `'results'`.
  В `src/render/app.ts` состояние для контроллера вычисляется через
  `resolveBackScreen(screen.current, hasRunResults(world))`, поэтому Back с
  результатов вызывает существующий `goToMenu()` (меню, забег не
  продолжается), а не `pauseGame()`.

- `BackButtonController.attach()` делает динамический импорт `@capacitor/core`
  и `@capacitor/app`, проверяет `Capacitor.isNativePlatform()` и только на
  нативной платформе вешает `App.addListener('backButton', ...)` в
  `try/catch`. В браузере/тестах — no-op без ошибок.
- `detach()` снимает listener и вызывается в `AppHandle.destroy()`.
- Интеграция в `src/render/app.ts`: действия замкнуты на существующие
  `pauseGame()`, `goToMenu()`, `garage.close()`, `settings.close()`,
  `menu.showTab('game')`; игровая логика и E2E-сценарии не изменены.
- Unit-тесты `tests/native/back-button.test.ts` (10 тестов) покрывают все
  состояния, приоритет оверлея и `hasRunResults`/`resolveBackScreen`;
  интеграционный `tests/native/back-integration.test.ts` (6 тестов) поднимает
  `BackButtonController` с замоканными `@capacitor/core`/`@capacitor/app` и
  реальным `World`: Blitz `finished`, кампания `victory`, активные
  `treasure`/`collect`, Classic и приоритет оверлея.

## 6. Haptics-native (`@capacitor/haptics`)

- `src/audio/haptics.ts`: в `Haptics` добавлены `nativeVibrate`-выход,
  `setNativeVibrate()` и геттер `nativeSupported`. При включённой вибрации
  сначала пробуется нативный путь; при `false`/исключении/отсутствии —
  fallback на `navigator.vibrate` (прежнее поведение в браузере и тестах).
- `src/native/haptics.ts`: `attachNativeHaptics(haptics)` — динамический
  импорт `@capacitor/core` и `@capacitor/haptics` в `try/catch`, только на
  нативной платформе. Для каждого `HapticKind` используется
  `NativeHaptics.impact({ style })` (`ImpactStyle.Heavy/Medium/Light`) и
  `NativeHaptics.vibrate({ duration: pattern[0] })`. Нативный путь возвращает
  `Promise<boolean>`; при reject или `false` (H-1) `Haptics.vibrate`
  асинхронно откатывается на `navigator.vibrate`, если вибрация всё ещё
  включена. Синхронные фейки `true`/`false` сохранены для существующих тестов.
- В `app.ts` мост подключается при создании `Haptics`
  (`void attachNativeHaptics(haptics)`).
- Тесты: `tests/audio/haptics.test.ts` (16 тестов) — приоритет/fallback
  нативного пути, синхронные и асинхронные `false`/reject, отмена fallback
  при выключенной вибрации; `tests/native/haptics.test.ts` (2 теста) —
  безопасность моста в node/браузере; `tests/native/haptics-bridge.test.ts`
  (3 теста) — отклоняющие `impact`/`vibrate` вызывают `navigator.vibrate`,
  успешный путь его не вызывает.

## 7. Локальный статус сборки

- В окружении только **OpenJDK 11** (`/usr/lib/jvm/java-11-openjdk-amd64`) и
  **нет Android SDK** (`ANDROID_HOME`/`ANDROID_SDK_ROOT` не заданы,
  `~/Android/Sdk`, `/opt/android*`, `/usr/lib/android-sdk` отсутствуют);
  Android Gradle Plugin 8.7.2 требует JDK 17, поэтому локальный APK на этой
  машине не собирается.
- Фактическая попытка `cd android && ./gradlew assembleDebug --no-daemon`:
  Gradle wrapper 8.11.1 скачался (`gradle-8.11.1-all.zip`), демон стартовал
  на Java 11 и дошёл до `> Configure project : Evaluating root project
  'android'`, после чего вызовы завершались по таймауту (75 с, 120 с, 180 с;
  также `help --info`, `--offline`, `JAVA_TOOL_OPTIONS=-Djava.net.preferIPv4Stack=true`).
  Явного сообщения AGP об ошибке не получено; `android/app/build/outputs/apk`
  не создан, `.apk` отсутствует. Сеть до `dl.google.com` и Maven Central
  проверена через `curl` (HTTP 200), часть кэша Gradle (~42 МБ) заполнена.
- Вывод: `.apk` собирается в облаке (этап 6В реализован:
  `.github/workflows/release.yml`, job `android` на `ubuntu-latest` с JDK 21
  Temurin и предустановленным Android SDK: шаг проверяет
  `ANDROID_HOME`/`ANDROID_SDK_ROOT`, fallback `/usr/local/lib/android/sdk`,
  `platforms/android-35` и `build-tools`, без `setup-android`/`sdkmanager tools`;
  далее `npm ci`, `npm run build`, `npx cap sync android`,
  `./gradlew assembleDebug --no-daemon`, артефакт `snake-arena-debug-apk` и
  GitHub Release на теге `v*`; см. `docs/ci-cd.md`) и/или на машине с JDK 17+
  и Android SDK.
  Локально на JDK 11 — только подготовка проекта, `cap sync` и диагностика.

## 8. Команды

```bash
npm install
npm run build
npx cap sync android          # копирование dist/ в android/app/src/main/assets/public
npm run assets:icons          # Android-иконки (Pillow) + assert safe-padding
npm run typecheck
npm run test:run
npm run verify:dist
cd android && ./gradlew assembleDebug   # нужны JDK 17 + Android SDK
```

## 9. Проверки этапа 6 (после исправлений Release Gate)

- `npm run typecheck` — exit 0.
- `npm run build` — exit 0 (Vite 6.4.6, Capacitor-плагины вынесены в
  отдельные динамические чанки).
- `npm run test:run` — 92 файла, 793 теста (этап 7Б; на этапе 7А было 85/690, на этапе 6 — 70/607), все passed (включая
  `tests/android/icons.test.ts`, `tests/native/back-button.test.ts`,
  `tests/native/back-integration.test.ts`, `tests/native/haptics.test.ts`,
  `tests/native/haptics-bridge.test.ts`, `tests/updater/*` и dist-тесты).
- `npm run verify:dist` — exit 0; проверяются `dist/`, отсутствие
  `emblem-source`/`art-source`/`release`, размеры; при наличии
  `android/app/src/main/assets/public` он также проверяется на утечку
  исходников. В изолированном клоне каталога `assets/public` нет (создаётся
  `npx cap sync android`), поэтому эта ветка пропущена.
- `npm run verify:workflow` — exit 0, 78 проверок (включая порядок
  `typecheck → build → test:run → verify:dist`, наличие SDK-шага с
  `ANDROID_HOME` и отсутствие `setup-android`/`sdkmanager tools`).
- `npm run e2e` — 9/9 сценариев, 173/173 проверки; `npm run e2e:stress` —
  20/20 проверок.
- Локальная сборка APK в этом прогоне не выполнялась: нужны JDK 17+ и
  Android SDK (см. раздел 7); OTA-модуль/UI (6Б) и GitHub Actions (6В)
  реализованы: `src/updater/**`, `src/ui/updates.ts`,
  `.github/workflows/release.yml`, `scripts/verify-workflow.mjs`.
