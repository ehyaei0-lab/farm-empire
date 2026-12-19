/**
 * Localization architecture.
 *
 * The initial interface ships in English. Additional locales (Persian is the
 * first planned one) can be registered without touching gameplay modules.
 * Missing keys always fall back to English, and RTL direction is derived from
 * the active locale so future Persian support does not require engine changes.
 */
export type Locale = 'en' | 'fa';

type Catalog = Record<string, string>;

const english: Catalog = {
  'nav.build': 'Build',
  'nav.warehouse': 'Warehouse',
  'nav.goals': 'Goals',
  'nav.settings': 'Settings',
  'hud.cash': 'Cash',
  'hud.storage': 'Storage',
  'hud.nextGoal': 'Next goal',
  'hud.autoSave': 'Auto-save',
  'hud.saved': 'Saved',
  'hud.saving': 'Saving…',
  'hud.saveFailed': 'Save failed',
};

const catalogs: Partial<Record<Locale, Catalog>> = {
  en: english,
};

let activeLocale: Locale = 'en';

export function registerCatalog(locale: Locale, entries: Catalog): void {
  catalogs[locale] = { ...(catalogs[locale] ?? {}), ...entries };
}

export function isRtl(locale: Locale = activeLocale): boolean {
  return locale === 'fa';
}

export function setLocale(locale: Locale): void {
  activeLocale = locale;
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale;
    document.documentElement.dir = isRtl(locale) ? 'rtl' : 'ltr';
  }
}

export function getLocale(): Locale {
  return activeLocale;
}

export function t(key: string, fallback?: string): string {
  return (
    catalogs[activeLocale]?.[key] ??
    english[key] ??
    fallback ??
    key
  );
}
