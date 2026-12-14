import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const WEBP = join(ROOT, 'src/assets/emblem-512.webp');
const FAVICON = join(ROOT, 'public/favicon.png');
const ICON_192 = join(ROOT, 'public/icon-192.png');
const WEBP_LIMIT = 120 * 1024;
const TEXT_EXTENSIONS = new Set(['.ts', '.js', '.json', '.html', '.css', '.md', '.txt', '.svg']);

function readUInt24LE(buffer: Buffer, offset: number): number {
  return buffer[offset]! | (buffer[offset + 1]! << 8) | (buffer[offset + 2]! << 16);
}

interface WebpInfo {
  width: number;
  height: number;
  chunk: string;
}

function parseWebp(buffer: Buffer): WebpInfo | null {
  if (buffer.length < 16) return null;
  if (buffer.toString('ascii', 0, 4) !== 'RIFF') return null;
  if (buffer.toString('ascii', 8, 12) !== 'WEBP') return null;
  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const chunk = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const payload = offset + 8;
    if (chunk === 'VP8X') {
      if (payload + 10 > buffer.length) return null;
      return {
        width: 1 + readUInt24LE(buffer, payload + 4),
        height: 1 + readUInt24LE(buffer, payload + 7),
        chunk,
      };
    }
    if (chunk === 'VP8 ') {
      if (payload + 10 > buffer.length) return null;
      if (buffer[payload + 3] !== 0x9d || buffer[payload + 4] !== 0x01 || buffer[payload + 5] !== 0x2a) {
        return null;
      }
      return {
        width: buffer.readUInt16LE(payload + 6) & 0x3fff,
        height: buffer.readUInt16LE(payload + 8) & 0x3fff,
        chunk,
      };
    }
    if (chunk === 'VP8L') {
      if (payload + 5 > buffer.length) return null;
      const b0 = buffer[payload + 1]!;
      const b1 = buffer[payload + 2]!;
      const b2 = buffer[payload + 3]!;
      const b3 = buffer[payload + 4]!;
      return {
        width: 1 + (((b1 & 0x3f) << 8) | b0),
        height: 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6)),
        chunk,
      };
    }
    offset = payload + size + (size & 1);
  }
  return null;
}

function parsePng(buffer: Buffer): { width: number; height: number } {
  expect(buffer.toString('ascii', 1, 4)).toBe('PNG');
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function collect(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) collect(path, out);
    else out.push(path);
  }
  return out;
}

describe('Ассеты эмблемы', () => {
  it('emblem-512.webp существует, WebP, 512x512 и < 120 КБ', () => {
    expect(existsSync(WEBP)).toBe(true);
    const buffer = readFileSync(WEBP);
    expect(buffer.toString('ascii', 0, 4)).toBe('RIFF');
    expect(buffer.toString('ascii', 8, 12)).toBe('WEBP');
    expect(buffer.length).toBeLessThan(WEBP_LIMIT);
    const info = parseWebp(buffer);
    expect(info).not.toBeNull();
    expect(info?.width).toBe(512);
    expect(info?.height).toBe(512);
    expect(['VP8X', 'VP8 ', 'VP8L']).toContain(info?.chunk);
  });

  it('favicon.png 64x64 и icon-192.png 192x192', () => {
    expect(existsSync(FAVICON)).toBe(true);
    expect(existsSync(ICON_192)).toBe(true);
    expect(parsePng(readFileSync(FAVICON))).toEqual({ width: 64, height: 64 });
    expect(parsePng(readFileSync(ICON_192))).toEqual({ width: 192, height: 192 });
  });

  it('src/** и public/** не ссылаются на art-source', () => {
    const files = [...collect(join(ROOT, 'src')), ...collect(join(ROOT, 'public'))];
    expect(files.length).toBeGreaterThan(5);
    for (const file of files) {
      const dot = file.lastIndexOf('.');
      const ext = dot >= 0 ? file.slice(dot).toLowerCase() : '';
      if (!TEXT_EXTENSIONS.has(ext)) continue;
      const text = readFileSync(file, 'utf8');
      const index = text.indexOf('art-source');
      expect(index, `${relative(ROOT, file)} ссылается на art-source`).toBe(-1);
    }
  });

  it('оригинал emblem-source не импортируется через Vite', () => {
    const entry = readFileSync(join(ROOT, 'src/render/brand.ts'), 'utf8');
    expect(entry).toContain('emblem-512.webp');
    expect(entry).not.toContain('emblem-source');
  });
});
