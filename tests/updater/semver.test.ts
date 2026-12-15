import { describe, expect, it } from 'vitest';
import {
  compareSemver,
  isNewer,
  isValidSemver,
  parseSemver,
} from '../../src/updater/semver';

describe('SemVer 2.0.0: разбор', () => {
  it('разбирает major.minor.patch и prerelease/build', () => {
    const parsed = parseSemver('1.2.3-beta.1+exp.sha.5114f85');
    expect(parsed).not.toBeNull();
    expect(parsed?.major).toBe(1);
    expect(parsed?.minor).toBe(2);
    expect(parsed?.patch).toBe(3);
    expect(parsed?.prerelease).toEqual(['beta', '1']);
    expect(parsed?.build).toEqual(['exp', 'sha', '5114f85']);
    expect(parseSemver('0.0.0')?.major).toBe(0);
    expect(parseSemver('10.20.30')?.patch).toBe(30);
  });

  it('отклоняет нестрогие и некорректные строки', () => {
    const invalid = [
      '',
      '1',
      '1.2',
      '1.2.3.4',
      'v1.2.3',
      '01.2.3',
      '1.02.3',
      '1.2.03',
      '1.2.3-',
      '1.2.3-01',
      '1.2.3+',
      '1.2.3-alpha..1',
      ' 1.2.3',
      '1.2.3 ',
      '1.2.x',
      '-1.0.0',
      '1.2.3-+build',
    ];
    for (const value of invalid) {
      expect(parseSemver(value), value).toBeNull();
      expect(isValidSemver(value), value).toBe(false);
    }
  });

  it('принимает prerelease с буквенно-цифровыми идентификаторами', () => {
    expect(parseSemver('1.0.0-alpha')?.prerelease).toEqual(['alpha']);
    expect(parseSemver('1.0.0-0.3.7')?.prerelease).toEqual(['0', '3', '7']);
    expect(parseSemver('1.0.0-x-y-z.--')?.prerelease).toEqual(['x-y-z', '--']);
    expect(isValidSemver('1.0.0+build-1')).toBe(true);
  });
});

describe('SemVer 2.0.0: сравнение', () => {
  it('сравнивает major/minor/patch численно', () => {
    expect(compareSemver('1.0.0', '1.0.0')).toBe(0);
    expect(compareSemver('1.0.0', '2.0.0')).toBe(-1);
    expect(compareSemver('2.0.0', '1.9.9')).toBe(1);
    expect(compareSemver('1.2.0', '1.10.0')).toBe(-1);
    expect(compareSemver('1.10.0', '1.2.0')).toBe(1);
    expect(compareSemver('1.0.1', '1.0.0')).toBe(1);
  });

  it('учитывает приоритет prerelease по правилам SemVer', () => {
    expect(compareSemver('1.0.0-alpha', '1.0.0')).toBe(-1);
    expect(compareSemver('1.0.0', '1.0.0-alpha')).toBe(1);
    expect(compareSemver('1.0.0-alpha', '1.0.0-alpha.1')).toBe(-1);
    expect(compareSemver('1.0.0-alpha.1', '1.0.0-alpha.beta')).toBe(-1);
    expect(compareSemver('1.0.0-alpha.beta', '1.0.0-beta')).toBe(-1);
    expect(compareSemver('1.0.0-beta', '1.0.0-beta.2')).toBe(-1);
    expect(compareSemver('1.0.0-beta.2', '1.0.0-beta.11')).toBe(-1);
    expect(compareSemver('1.0.0-beta.11', '1.0.0-rc.1')).toBe(-1);
    expect(compareSemver('1.0.0-rc.1', '1.0.0')).toBe(-1);
    expect(compareSemver('1.0.0-alpha.1', '1.0.0-alpha.1')).toBe(0);
  });

  it('игнорирует build-метаданные при сравнении', () => {
    expect(compareSemver('1.0.0+aaa', '1.0.0+zzz')).toBe(0);
    expect(isNewer('1.0.0+zzz', '1.0.0+aaa')).toBe(false);
  });

  it('isNewer возвращает true только для строго новее', () => {
    expect(isNewer('1.1.0', '1.0.0')).toBe(true);
    expect(isNewer('1.0.0', '1.0.0')).toBe(false);
    expect(isNewer('0.9.9', '1.0.0')).toBe(false);
    expect(isNewer('1.0.0-rc.1', '1.0.0')).toBe(false);
    expect(isNewer('1.0.0', '1.0.0-rc.1')).toBe(true);
  });

  it('на некорректных версиях безопасно возвращает null/false', () => {
    expect(compareSemver('1.0', '1.0.0')).toBeNull();
    expect(compareSemver('1.0.0', 'bad')).toBeNull();
    expect(compareSemver('bad', 'bad')).toBeNull();
    expect(isNewer('garbage', '1.0.0')).toBe(false);
    expect(isNewer('2.0.0', 'garbage')).toBe(false);
  });
});
