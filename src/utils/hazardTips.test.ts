// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { getHazardFallbackTips } from './hazardTips';
import type { TacticalHazardType } from '../services/geminiService';
import type { Language } from '../translations';

describe('getHazardFallbackTips', () => {
    it('un avís AMBER de vent sense tips en rep un de vent', () => {
        expect(getHazardFallbackTips('AMBER', 'WIND', 'ca')).toEqual([
            { category: 'WIND', text: 'Ratxes fortes: poden caure branques, testos i objectes solts' },
        ]);
    });

    // 30-11-2026: deien què s'havia de fer ("Boira: Modereu la velocitat i encengueu els llums"). Ara només avisen del
    // perill i del que pot passar, com els tips de la IA.
    it('cap idioma no dona consells: ni imperatius ni "precaució"', () => {
        const ADVICE: Record<Language, RegExp> = {
            ca: /reduïu|modereu|extremeu|eviteu|encengueu|enceneu|hidrateu|abrigueu|busqueu|assegureu|limiteu|protegiu|conduïu|precaució|prudència/i,
            es: /reduzca|reducir|moderar|extremar|evitar|encender|hidrat|abrig|buscar|asegurar|limitar|proteger|conducir|precaución|prudencia/i,
            fr: /réduisez|modérez|redoublez|évitez|allumez|hydratez|couvrez|abritez|fixez|limitez|protégez|roulez|prudence/i,
            en: /slow down|avoid|turn on|stay |secure|seek|shelter|take care|dress|limit|protect|drive|caution|careful/i,
        };
        const hazards: TacticalHazardType[] = ['WIND', 'RAIN', 'HEAT', 'COLD', 'THERMAL', 'CONVECTIVE', 'SNOW_ICE', 'VISIBILITY', 'AIR_QUALITY'];
        for (const lang of Object.keys(ADVICE) as Language[]) {
            for (const hazard of hazards) {
                const [tip] = getHazardFallbackTips('RED', hazard, lang);
                expect(tip.text, `${lang}/${hazard}`).not.toMatch(ADVICE[lang]);
            }
        }
    });

    it('RED també, amb la categoria del perill (fred → THERMAL, tempesta → HAZARD, pluja → SKY)', () => {
        expect(getHazardFallbackTips('RED', 'COLD', 'en')[0].category).toBe('THERMAL');
        expect(getHazardFallbackTips('RED', 'CONVECTIVE', 'es')[0].category).toBe('HAZARD');
        expect(getHazardFallbackTips('AMBER', 'RAIN', 'fr')[0].category).toBe('SKY');
    });

    it('GREEN, sense nivell o sense perill: cap consell (la regla de ferro continua valent)', () => {
        expect(getHazardFallbackTips('GREEN', 'WIND', 'ca')).toEqual([]);
        expect(getHazardFallbackTips(undefined, 'WIND', 'ca')).toEqual([]);
        expect(getHazardFallbackTips('AMBER', 'NONE', 'ca')).toEqual([]);
        expect(getHazardFallbackTips('AMBER', undefined, 'ca')).toEqual([]);
    });

    it('els 4 idiomes tenen un avís per a cada perill, amb el format "Perill: què pot passar" i 15 paraules com a molt', () => {
        const langs: Language[] = ['ca', 'es', 'en', 'fr'];
        const hazards: TacticalHazardType[] = ['WIND', 'RAIN', 'HEAT', 'COLD', 'THERMAL', 'CONVECTIVE', 'SNOW_ICE', 'VISIBILITY', 'AIR_QUALITY'];
        for (const lang of langs) {
            for (const hazard of hazards) {
                const [tip] = getHazardFallbackTips('AMBER', hazard, lang);
                expect(tip?.text, `${lang}/${hazard}`).toMatch(/^[^:]+ ?: \S/);
                expect(tip.text.split(/\s+/).filter(w => w !== ':').length, `${lang}/${hazard}`).toBeLessThanOrEqual(15);
            }
        }
    });
});
