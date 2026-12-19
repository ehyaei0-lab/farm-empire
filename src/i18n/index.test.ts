import { afterEach, describe, expect, it } from 'vitest';
import { getLocale, isRtl, registerCatalog, setLocale, t } from './index';

describe('localization support', () => {
  afterEach(() => setLocale('en'));

  it('serves English copy by default and falls back for missing keys', () => {
    expect(t('nav.build')).toBe('Build');
    expect(t('missing.key', 'Fallback copy')).toBe('Fallback copy');
    expect(getLocale()).toBe('en');
    expect(isRtl()).toBe(false);
  });

  it('accepts added Persian translations and exposes RTL direction for future layout support', () => {
    registerCatalog('fa', {
      'nav.build': 'ساخت',
      'hud.cash': 'پول',
    });
    setLocale('fa');
    expect(t('nav.build')).toBe('ساخت');
    expect(t('hud.cash')).toBe('پول');
    // Untranslated keys remain safely in English.
    expect(t('nav.goals')).toBe('Goals');
    expect(isRtl()).toBe(true);
    expect(getLocale()).toBe('fa');
  });
});
