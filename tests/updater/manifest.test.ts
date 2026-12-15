import { describe, expect, it } from 'vitest';
import { isValidHttpsUrl, parseUpdateManifest } from '../../src/updater/manifest';

function validManifest(): Record<string, unknown> {
  return {
    version: '1.1.0',
    currentVersion: '1.0.0',
    minNativeVersion: '1.0.0',
    date: '2026-12-15T12:00:00Z',
    changelog: 'Новые бонусы и оптимизация',
    url: 'https://lbb4000-dotcom.github.io/snake-arena/dist.zip',
    ios: '1.0.0',
    android: '1.0.0',
    assets: ['dist.zip'],
  };
}

describe('Манифест OTA: parseUpdateManifest', () => {
  it('принимает валидный объект и JSON-строку', () => {
    const manifest = parseUpdateManifest(validManifest());
    expect(manifest).not.toBeNull();
    expect(manifest).toEqual(validManifest());
    const fromString = parseUpdateManifest(JSON.stringify(validManifest()));
    expect(fromString).toEqual(validManifest());
    expect(manifest?.url).toBe('https://lbb4000-dotcom.github.io/snake-arena/dist.zip');
  });

  it('игнорирует неизвестные дополнительные поля', () => {
    const raw = { ...validManifest(), extra: 'ignored', nested: { a: 1 } };
    const manifest = parseUpdateManifest(raw);
    expect(manifest).not.toBeNull();
    expect(manifest).toEqual(validManifest());
  });

  it('требует поле url: отсутствие даёт null', () => {
    const raw = validManifest();
    delete raw.url;
    expect(parseUpdateManifest(raw)).toBeNull();
  });

  it('отклоняет http://, относительный и небезопасный url', () => {
    const badUrls = [
      'http://lbb4000-dotcom.github.io/snake-arena/dist.zip',
      '/snake-arena/dist.zip',
      'dist.zip',
      '//lbb4000-dotcom.github.io/snake-arena/dist.zip',
      'ftp://example.com/dist.zip',
      'javascript:alert(1)',
      'https://',
      ' https://example.com/dist.zip',
      '',
      42,
    ];
    for (const url of badUrls) {
      const raw = { ...validManifest(), url };
      expect(parseUpdateManifest(raw), String(url)).toBeNull();
    }
    expect(isValidHttpsUrl('https://example.com/a.zip')).toBe(true);
    expect(isValidHttpsUrl('http://example.com/a.zip')).toBe(false);
    expect(isValidHttpsUrl(null)).toBe(false);
  });

  it('не падает на не-объектах и мусоре', () => {
    const garbage: unknown[] = [
      null,
      undefined,
      true,
      123,
      [],
      ['dist.zip'],
      'not a json',
      '{}',
      '{"version":"1.0.0"',
      () => undefined,
      new Date(),
    ];
    for (const value of garbage) {
      expect(() => parseUpdateManifest(value)).not.toThrow();
      expect(parseUpdateManifest(value)).toBeNull();
    }
  });

  it('проверяет типы и обязательность всех полей', () => {
    const mutations: Record<string, unknown>[] = [
      { ...validManifest(), version: 110 },
      { ...validManifest(), version: '1.1' },
      { ...validManifest(), currentVersion: null },
      { ...validManifest(), minNativeVersion: 'latest' },
      { ...validManifest(), date: '15.12.2026' },
      { ...validManifest(), date: 20261215 },
      { ...validManifest(), changelog: 123 },
      { ...validManifest(), changelog: '   ' },
      { ...validManifest(), ios: 1 },
      { ...validManifest(), ios: '' },
      { ...validManifest(), android: null },
      { ...validManifest(), assets: 'dist.zip' },
      { ...validManifest(), assets: ['dist.zip', 123] },
      { ...validManifest(), assets: [''] },
    ];
    for (const raw of mutations) {
      expect(parseUpdateManifest(raw), JSON.stringify(raw)).toBeNull();
    }
    const missingDate = validManifest();
    delete missingDate.date;
    expect(parseUpdateManifest(missingDate)).toBeNull();
    const missingChangelog = validManifest();
    delete missingChangelog.changelog;
    expect(parseUpdateManifest(missingChangelog)).toBeNull();
  });
});
