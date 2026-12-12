// src/i18n.ts
// Les cadenes del radar i del mapa del vent. Abans les servia i18next (amb react-i18next i el detector de l'idioma del
// navegador): uns 52 KB al bloc principal, que es baixaven en obrir l'app, per a unes vuitanta cadenes que ja són a
// TRANSLATIONS. I eren dos sistemes d'idioma: i18next en duia un de propi, que calia anar sincronitzant amb el de l'app.
// Aquest mòdul fa el que el radar en feia servir, i prou:
// - t(clau) i t(clau, 'valor per defecte') llegeixen TRANSLATIONS[idioma][clau]; si no hi és, la catalana; si tampoc,
//   el valor per defecte; si tampoc, la clau (com i18next amb fallbackLng 'ca');
// - la interpolació {{nom}} amb t(clau, { nom: ... });
// - el plural amb count: clau_one / clau_other segons Intl.PluralRules (també defaultValue_one / defaultValue_other).
// L'idioma és sempre el de l'app: usePreferences().lang, que hi posa useI18nLanguageSync.
import { useCallback, useSyncExternalStore } from 'react';
import { TRANSLATIONS, type Language } from './translations';
import { readStorage } from './utils/safeStorage';

export type TranslateVars = { [name: string]: unknown; count?: number; defaultValue?: string };
export type TranslateFn = (key: string, arg?: string | TranslateVars) => string;

const LANGS: readonly Language[] = ['ca', 'es', 'en', 'fr'];
const asLanguage = (value: string | null | undefined): Language | null =>
  LANGS.find(l => l === value) ?? null;

// El mateix valor amb què arrenca usePreferences(): el radar ja hi és bé abans del primer efecte.
let current: Language = asLanguage(readStorage('meteoai_lang')) ?? 'ca';
const listeners = new Set<() => void>();

export const getLanguage = (): Language => current;

export function changeLanguage(lang: Language): void {
  if (lang === current || !asLanguage(lang)) return;
  current = lang;
  listeners.forEach(listener => listener());
}

const lookup = (lang: Language, key: string): string | undefined => {
  const value = (TRANSLATIONS[lang] as unknown as Record<string, unknown> | undefined)?.[key];
  return typeof value === 'string' ? value : undefined;
};

const pluralRules = new Map<Language, Intl.PluralRules>();
const pluralForm = (lang: Language, count: number): string => {
  let rules = pluralRules.get(lang);
  if (!rules) {
    rules = new Intl.PluralRules(lang);
    pluralRules.set(lang, rules);
  }
  return rules.select(count);
};

export function translate(lang: Language, key: string, arg?: string | TranslateVars): string {
  const vars: TranslateVars = typeof arg === 'string' ? { defaultValue: arg } : (arg ?? {});
  const fromDict = (k: string) => lookup(lang, k) ?? lookup('ca', k);
  let template: string | undefined;
  if (typeof vars.count === 'number') {
    const form = pluralForm(lang, vars.count);
    const byForm = vars[`defaultValue_${form}`];
    const other = vars.defaultValue_other;
    template = fromDict(`${key}_${form}`) ?? fromDict(`${key}_other`)
      ?? (typeof byForm === 'string' ? byForm : undefined) ?? (typeof other === 'string' ? other : undefined);
  }
  template ??= fromDict(key) ?? vars.defaultValue ?? key;
  return template.replace(/\{\{\s*([\w]+)\s*\}\}/g, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

/** El t() del radar, en l'idioma de l'app; es torna a pintar si l'idioma canvia. */
export function useTranslation(): { t: TranslateFn; lang: Language } {
  const lang = useSyncExternalStore(subscribe, getLanguage, getLanguage);
  const t = useCallback<TranslateFn>((key, arg) => translate(lang, key, arg), [lang]);
  return { t, lang };
}
