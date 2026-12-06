import { describe, expect, it } from 'vitest';
import { selectRegionalModel } from './regionalModels';

// La cantonada sud-oest d'AROME HD queda fora (vegeu la nota de l'entrada AROME_HD): a prop de la vora del domini
// AROME perd bona part de la pluja, i amb pluviòmetres oficials hi surt pitjor que el model global.
describe('selectRegionalModel a la cantonada sud-oest d\'AROME HD', () => {
    it.each([
        ['Évora', 38.57, -7.91],
        ['Beja', 38.02, -7.86],
        ['Elvas', 38.88, -7.16],
        ['Olivença', 38.68, -7.10],
        ['Portalegre', 39.29, -7.43],
        ['Valencia de Alcántara', 39.41, -7.24],
        ['Castelo Branco', 39.82, -7.49],
        ['Lisboa', 38.72, -9.14],
    ])('%s es queda amb el model global', (_name, lat, lon) => {
        expect(selectRegionalModel(lat, lon)).toBeNull();
    });

    it.each([
        ['Badajoz', 38.88, -6.97],
        ['Mérida', 38.92, -6.34],
        ['Càceres', 39.47, -6.37],
        ['Guarda', 40.54, -7.27],
        ['Viseu', 40.66, -7.91],
        ['Ourense', 42.34, -7.86],
        ['Barcelona', 41.39, 2.17],
        ['Alacant', 38.35, -0.48],
    ])('%s continua amb AROME HD', (_name, lat, lon) => {
        expect(selectRegionalModel(lat, lon)?.id).toBe('AROME_HD');
    });
});
