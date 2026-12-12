// src/hooks/useI18nLanguageSync.ts
// Les cadenes del radar i del mapa del vent (src/i18n.ts) segueixen l'idioma triat a l'app: usePreferences().lang és la
// font de veritat i aquí només s'hi copia. Es crida des de useAppController, des de la primera pantalla: abans es feia
// en muntar-se els modals del tauler i, a la benvinguda, l'avís d'actualització sortia en l'idioma del navegador.
import { useEffect } from 'react';
import { changeLanguage } from '../i18n';
import type { Language } from '../translations';

export function useI18nLanguageSync(lang: Language): void {
  useEffect(() => { changeLanguage(lang); }, [lang]);
}
