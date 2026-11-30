// src/utils/snowLevelText.ts
// Textos compartits de la cota de neu i la isoterma 0 °C quan no es poden donar com una xifra normal (vegeu
// isFreezingLevelBelowGround i isSnowLevelInversion a rules/winterRules.ts). Tots els llocs que mostren la cota o la
// isoterma (giny i modal de cota, modal de tempesta, taula del model regional, gràfics, detall del dia) diuen el mateix.
import type { Language } from '../translations';

export interface SnowLevelText {
    /** Isoterma per sota del terra del lloc (en lloc d'una xifra negativa o sense sentit). */
    belowGround: string;
    /** Versió curta per a columnes estretes. */
    belowGroundShort: string;
    /** Inversió: a terra fa 0 °C o menys i més amunt hi ha una capa per sobre de 0 °C. */
    inversion: string;
    /** Versió curta per a columnes estretes. */
    inversionShort: string;
    /**
     * Per què no es dona cap cota. Diu només el que se sap: amb la isoterma més alta i la temperatura a terra no es pot
     * calcular (pot nevar fins a baix o caure pluja que es glaça, segons com sigui de càlida la capa). No diu què s'ha de fer.
     */
    inversionHint: string;
    /** Nota curta sota la xifra (targetes petites). */
    inversionNote: string;
    /**
     * El perill que se sap: què hi sol caure. A 45 aeroports europeus, l'hivern 2025-26, les 572 hores d'inversió amb
     * precipitació van ser pluja gelant el 62 % (neu 20 %, aiguaneu 9 %, pluja 8 %, grànuls de gel 1 %): vegeu
     * meteoai-verificacio/cota-neu/README.md. Diu el perill, no què s'ha de fer.
     */
    inversionPrecip: string;
}

const TEXT: Record<Language, SnowLevelText> = {
    ca: {
        belowGround: 'Sota el terra',
        belowGroundShort: 'Sota terra',
        inversion: 'Inversió',
        inversionShort: 'Inv.',
        inversionHint: 'A terra fa 0 °C o menys i més amunt fa més calor: la cota de neu no es pot calcular',
        inversionNote: 'més calor en altura',
        inversionPrecip: 'Si hi precipita, sovint és pluja que es glaça en tocar terra',
    },
    es: {
        belowGround: 'Bajo el suelo',
        belowGroundShort: 'Bajo suelo',
        inversion: 'Inversión',
        inversionShort: 'Inv.',
        inversionHint: 'En el suelo hace 0 °C o menos y más arriba hace más calor: la cota de nieve no se puede calcular',
        inversionNote: 'más calor en altura',
        inversionPrecip: 'Si precipita, a menudo es lluvia que se hiela al tocar el suelo',
    },
    en: {
        belowGround: 'Below ground',
        belowGroundShort: 'Below ground',
        inversion: 'Inversion',
        inversionShort: 'Inv.',
        inversionHint: "0 °C or below at ground level and warmer higher up: the snow level can't be calculated",
        inversionNote: 'warmer aloft',
        inversionPrecip: 'If anything falls, it is often rain that freezes on contact with the ground',
    },
    fr: {
        belowGround: 'Sous le sol',
        belowGroundShort: 'Sous le sol',
        inversion: 'Inversion',
        inversionShort: 'Inv.',
        inversionHint: '0 °C ou moins au sol et plus doux en altitude : la limite pluie-neige ne peut pas être calculée',
        inversionNote: 'plus doux en altitude',
        inversionPrecip: "S'il y a des précipitations, c'est souvent de la pluie qui gèle au contact du sol",
    },
};

export const getSnowLevelText = (lang: string | null | undefined): SnowLevelText =>
    TEXT[(lang ?? 'ca') as Language] ?? TEXT.ca;
