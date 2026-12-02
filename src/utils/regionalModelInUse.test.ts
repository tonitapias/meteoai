import { describe, it, expect } from 'vitest';
import { regionalModelInUse } from './regionalModelInUse';
import { REGIONAL_MODELS } from '../constants/regionalModels';

const AROME = REGIONAL_MODELS.find(m => m.id === 'AROME_HD')!;

describe('regionalModelInUse — el model d\'alta resolució que fa servir de debò la previsió', () => {
    it('el model de la ubicació, si la previsió d\'ara en surt (current.source)', () => {
        expect(regionalModelInUse(AROME, 'AROME HD')).toBe(AROME);
    });

    it('dins del rectangle però sense dades seves (la capçalera diu "Model global"): cap', () => {
        expect(regionalModelInUse(AROME, 'ECMWF')).toBeNull();
        expect(regionalModelInUse(AROME, undefined)).toBeNull();
        expect(regionalModelInUse(AROME, null)).toBeNull();
    });

    it('si la previsió surt d\'un altre model regional, tampoc (el modal obriria un model que no és el de la previsió)', () => {
        expect(regionalModelInUse(AROME, 'ICON-D2')).toBeNull();
    });

    it('fora de cobertura (cap model a la ubicació): cap', () => {
        expect(regionalModelInUse(null, 'AROME HD')).toBeNull();
        expect(regionalModelInUse(undefined, 'AROME HD')).toBeNull();
    });
});
