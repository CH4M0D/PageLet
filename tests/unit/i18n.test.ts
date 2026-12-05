import { describe, expect, it } from 'vitest';
import { createTranslator, isLocale, type MessageKey } from '../../src/i18n/index.js';

describe('i18n', () => {
  const t = createTranslator('en');

  it('looks up nested keys', () => {
    expect(t('errors.notFound.title')).toBe('Page not found');
  });

  it('interpolates parameters and leaves unknown placeholders alone', () => {
    expect(t('errors.errorCode', { status: 404 })).toBe('Error 404');
    expect(t('errors.errorCode')).toBe('Error {status}');
  });

  it('chooses plural forms from params.count', () => {
    expect(t('time.readingMinutes', { count: 1 })).toBe('1 min read');
    expect(t('time.readingMinutes', { count: 7 })).toBe('7 min read');
  });

  it('falls back to the key when a message is missing', () => {
    expect(t('does.not.exist' as MessageKey)).toBe('does.not.exist');
  });

  it('only accepts known locales', () => {
    expect(isLocale('en')).toBe(true);
    expect(isLocale('xx')).toBe(false);
    expect(isLocale('toString')).toBe(false);
  });
});
