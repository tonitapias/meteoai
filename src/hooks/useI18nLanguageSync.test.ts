// src/hooks/useI18nLanguageSync.test.ts
import { describe, it, expect, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { changeLanguage, getLanguage, translate } from '../i18n';
import { TRANSLATIONS, type Language } from '../translations';
import { useI18nLanguageSync } from './useI18nLanguageSync';

describe('useI18nLanguageSync', () => {
    afterEach(() => { changeLanguage('ca'); });

    it("les cadenes del radar prenen l'idioma triat a l'app, i el segueixen quan canvia", () => {
        changeLanguage('en'); // p. ex. un idioma d'abans
        const { rerender } = renderHook(({ lang }: { lang: Language }) => useI18nLanguageSync(lang), { initialProps: { lang: 'ca' as Language } });
        expect(getLanguage()).toBe('ca');
        expect(translate(getLanguage(), 'movedAction')).toBe(TRANSLATIONS.ca.movedAction);

        rerender({ lang: 'fr' });
        expect(getLanguage()).toBe('fr');
    });
});
