import { describe, it, expect } from 'vitest';
import { unavailableSourceForPlace } from './alertSources';

describe('unavailableSourceForPlace: la font que falla només compta si és la del lloc', () => {
    it.each([
        ['València', 'Europe/Madrid', 'aemet'],
        ['Las Palmas', 'Atlantic/Canary', 'aemet'],
        ['Ceuta', 'Africa/Ceuta', 'aemet'],
        ['Friburg', 'Europe/Berlin', 'dwd'],
        ['Lió', 'Europe/Paris', 'meteofrance'],
        ['Lisboa', 'Europe/Lisbon', 'ipma'],
        ['Roma', 'Europe/Rome', 'italy'],
        ['Oklahoma', 'America/Chicago', 'nws'],
        ['Indianapolis', 'America/Indiana/Indianapolis', 'nws']
    ] as const)('%s', (_place, timeZone, source) => {
        expect(unavailableSourceForPlace(['nws', 'aemet', 'meteofrance', 'ipma', 'dwd', 'italy'], timeZone)).toBe(source);
    });

    it('Perpinyà i Andorra són dins de la capsa de Catalunya, però Meteocat no en respon', () => {
        expect(unavailableSourceForPlace(['meteocat'], 'Europe/Paris')).toBeNull();
        expect(unavailableSourceForPlace(['meteocat'], 'Europe/Andorra')).toBeNull();
        expect(unavailableSourceForPlace(['meteocat'], 'Europe/Madrid')).toBe('meteocat');
    });

    it('Estrasburg no depèn de DWD, ni Toronto de NWS; sense zona horària no se sap', () => {
        expect(unavailableSourceForPlace(['dwd'], 'Europe/Paris')).toBeNull();
        expect(unavailableSourceForPlace(['nws'], 'America/Toronto')).toBeNull();
        expect(unavailableSourceForPlace(['aemet'], undefined)).toBeNull();
    });
});
