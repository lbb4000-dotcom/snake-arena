/**
 * Конфигурация self-hosted OTA (этап 6Б): GitHub Pages репозитория
 * `lbb4000-dotcom/snake-arena`. Манифест и архив `dist.zip` лежат рядом
 * с базой; сетевые запросы делает только `UpdateService.check` с таймаутом.
 */
export const GITHUB_PAGES_BASE_URL = 'https://lbb4000-dotcom.github.io/snake-arena/';
export const MANIFEST_URL = `${GITHUB_PAGES_BASE_URL}manifest.json`;
export const DIST_ZIP_URL = `${GITHUB_PAGES_BASE_URL}dist.zip`;
export const MANIFEST_TIMEOUT_MS = 3500;
