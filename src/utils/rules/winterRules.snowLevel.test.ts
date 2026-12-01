// Cota de neu i isoterma amb el terra glaçat: casos reals de Kíev (169 m) i Bucarest (83 m), 30-11 i 2/3-12-2026.
import { describe, it, expect } from 'vitest';
import { calculateSnowLevel, isFreezingLevelBelowSeaLevel, isSnowLevelInversion, resolveSnowLevel, surfacePrecipType } from './winterRules';

describe('cota de neu amb el terra glaçat', () => {
    describe('isoterma negativa (ICON l\'extrapola: -50 a -250 m a Kíev)', () => {
        it('una isoterma negativa és per sota del nivell del mar (es mostra "< 0 m")', () => {
            expect(isFreezingLevelBelowSeaLevel(-200)).toBe(true);
            expect(isFreezingLevelBelowSeaLevel(-1280)).toBe(true);
        });
        it('0 m o més es mostra amb la xifra, encara que quedi per sota del lloc (100 m a Kíev, a 169 m)', () => {
            expect(isFreezingLevelBelowSeaLevel(0)).toBe(false);
            expect(isFreezingLevelBelowSeaLevel(100)).toBe(false);
            expect(isFreezingLevelBelowSeaLevel(1420)).toBe(false);
        });
        it('sense isoterma no es diu res', () => {
            expect(isFreezingLevelBelowSeaLevel(null)).toBe(false);
            expect(isFreezingLevelBelowSeaLevel(Number.NaN)).toBe(false);
        });
        it('la cota continua sent 0 m (neu a qualsevol altitud), no una cota negativa', () => {
            expect(resolveSnowLevel(-200, 169, -7)).toBe(0);
        });
    });

    describe('inversió: a terra glaça i la isoterma és amunt (capa càlida en altura)', () => {
        it('Bucarest, 3-12 02 h: -5 °C a terra, isoterma 1.610 m → no es dona cota', () => {
            expect(isSnowLevelInversion(1610, 83, -5.1)).toBe(true);
            expect(resolveSnowLevel(1610, 83, -5.1)).toBeNull();
        });
        it('Kíev, 1-12 20 h: -7 °C a terra, isoterma 1.420 m → no es dona cota (abans 1.120 m)', () => {
            expect(resolveSnowLevel(1420, 169, -7)).toBeNull();
        });
        it('0 °C just a terra també compta com a terra glaçat', () => {
            expect(isSnowLevelInversion(1400, 169, 0)).toBe(true);
        });
        it('si la cota queda per sota del lloc, la xifra no contradiu el terra glaçat i es manté', () => {
            // Isoterma a 350 m amb -5 °C a 83 m: cota 50 m, per sota del lloc.
            expect(isSnowLevelInversion(350, 83, -5)).toBe(false);
            expect(resolveSnowLevel(350, 83, -5)).toBe(50);
        });
        it('amb el terra per sobre de 0 °C és una cota normal', () => {
            expect(isSnowLevelInversion(1420, 169, 0.5)).toBe(false);
            expect(resolveSnowLevel(1420, 169, 0.5)).toBe(1120);
        });
        it('sense temperatura no es pot jutjar: cota normal', () => {
            expect(resolveSnowLevel(1420, 169, null)).toBe(calculateSnowLevel(1420));
        });
        it('sense isoterma no es dona cota ni inversió', () => {
            expect(isSnowLevelInversion(null, 169, -7)).toBe(false);
            expect(resolveSnowLevel(undefined, 169, -7)).toBeNull();
        });
    });
});

// Què cau si el radar veu precipitació que la previsió no té: la regla de la neu del motor (determineSnowCode).
describe('surfacePrecipType', () => {
    it('lluny de la isoterma, pluja', () => {
        expect(surfacePrecipType(12, 2500, 100)).toBe('rain');
        expect(surfacePrecipType(3, 1200, 100)).toBe('rain');
    });
    it('entre 1 i 4 °C amb la isoterma a menys de 300 m per sobre del lloc: aiguaneu (la neu es fon en part en baixar)', () => {
        expect(surfacePrecipType(3, 1350, 1200)).toBe('sleet');
    });
    it('amb la isoterma per sota del lloc, neu encara que faci més d\'1 °C', () => {
        expect(surfacePrecipType(1.5, 1400, 1500)).toBe('snow');
    });
    it('fins a 1 °C, neu (Pica d\'Estats, 23-11-2026: -8 °C)', () => {
        expect(surfacePrecipType(-8, 1500, 3143)).toBe('snow');
        expect(surfacePrecipType(0.5, 900, 800)).toBe('snow');
    });
    it('amb inversió no es pot dir (Bucarest, 2/3-12-2026: -7 °C a 83 m i la isoterma a 1.610 m)', () => {
        expect(surfacePrecipType(-7, 1610, 83)).toBe('inversion');
    });
});
