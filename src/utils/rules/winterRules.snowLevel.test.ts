// Cota de neu i isoterma amb el terra glaçat: casos reals de Kíev (169 m) i Bucarest (83 m), 30-11 i 2/3-12-2026.
import { describe, it, expect } from 'vitest';
import { calculateSnowLevel, isFreezingLevelBelowGround, isSnowLevelInversion, resolveSnowLevel } from './winterRules';

describe('cota de neu amb el terra glaçat', () => {
    describe('isoterma sota el terra (ICON l\'extrapola: -50 a -250 m a Kíev)', () => {
        it('una isoterma negativa o per sota del lloc queda sota el terreny (es mostra "en superfície")', () => {
            expect(isFreezingLevelBelowGround(-200, 169)).toBe(true);
            expect(isFreezingLevelBelowGround(100, 169)).toBe(true);
            expect(isFreezingLevelBelowGround(0, 169)).toBe(true);
        });
        it('una isoterma per sobre del lloc no ho és', () => {
            expect(isFreezingLevelBelowGround(169, 169)).toBe(false);
            expect(isFreezingLevelBelowGround(1420, 169)).toBe(false);
        });
        it('sense isoterma no es diu res', () => {
            expect(isFreezingLevelBelowGround(null, 169)).toBe(false);
            expect(isFreezingLevelBelowGround(Number.NaN, 169)).toBe(false);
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
