import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const DIST = join(ROOT, 'dist');
const MAX_FILE_BYTES = 1.5 * 1024 * 1024;

interface FileInfo {
  path: string;
  size: number;
}

function collect(dir: string, out: FileInfo[] = []): FileInfo[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) collect(path, out);
    else out.push({ path, size: statSync(path).size });
  }
  return out;
}

const hasDist = existsSync(join(DIST, 'index.html'));

describe('Артефакт сборки dist/', () => {
  it.skipIf(!hasDist)('нет файлов больше 1.5 МБ', () => {
    const files = collect(DIST);
    expect(files.length).toBeGreaterThan(0);
    const oversized = files.filter((file) => file.size > MAX_FILE_BYTES);
    expect(
      oversized.map((file) => `${relative(ROOT, file.path)}: ${file.size}`),
      'файлы больше 1.5 МБ',
    ).toEqual([]);
  });

  it.skipIf(!hasDist)('исходник emblem-source не попадает в dist', () => {
    const files = collect(DIST);
    const leaked = files.filter((file) => file.path.toLowerCase().includes('emblem-source'));
    expect(leaked.map((file) => relative(ROOT, file.path))).toEqual([]);
  });

  it.skipIf(!hasDist)('готовая эмблема WebP и иконки присутствуют в dist', () => {
    const files = collect(DIST);
    expect(files.some((file) => file.path.endsWith('.webp'))).toBe(true);
    expect(files.some((file) => file.path.endsWith('favicon.png'))).toBe(true);
    expect(files.some((file) => file.path.endsWith('icon-192.png'))).toBe(true);
  });
});

