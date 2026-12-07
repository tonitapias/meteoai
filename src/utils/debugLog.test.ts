import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    clearIncidents, getIncidents, MAX_INCIDENTS, recordIncident, recordSentryBreadcrumb, recordSentryEvent, subscribeIncidents
} from './debugLog';

afterEach(() => clearIncidents());

describe('debugLog', () => {
    it("desa l'esdeveniment de Sentry amb el servei de l'etiqueta i el missatge de l'excepció", () => {
        recordSentryEvent({
            level: 'warning',
            tags: { service: 'RegionalModelWorker', type: 'fallback' },
            exception: { values: [{ type: 'Error', value: 'Worker Critical Error' }] }
        });
        expect(getIncidents()[0]).toMatchObject({
            level: 'warning', source: 'RegionalModelWorker · fallback', message: 'Error: Worker Critical Error', count: 1
        });
    });

    it('un missatge sense nivell és un error; les transaccions i la informació no hi van', () => {
        recordSentryEvent({ message: 'Error del Worker meteoai-proxy: HTTP 502' });
        recordSentryEvent({ type: 'transaction', level: 'error', message: 'pageload' });
        recordSentryEvent({ level: 'info', message: 'res' });
        expect(getIncidents().map((i) => [i.level, i.message])).toEqual([['error', 'Error del Worker meteoai-proxy: HTTP 502']]);
    });

    it("de les molles, només les d'avís o d'error; d'una petició, el mètode, l'adreça sense la consulta i l'estat", () => {
        recordSentryBreadcrumb({ category: 'console', level: 'log', message: 'hola' });
        recordSentryBreadcrumb({ category: 'regional-model-worker', level: 'warning', message: 'Worker Timed Out - Fallback to Standard Model' });
        recordSentryBreadcrumb({
            category: 'fetch', level: 'error',
            data: { method: 'GET', url: 'https://api.open-meteo.com/v1/forecast?latitude=42.3&longitude=3.2', status_code: 503 }
        });
        recordSentryBreadcrumb({ category: 'xhr', level: 'error', data: { url: 'https://example.com/a?b=1' } });
        expect(getIncidents().map((i) => [i.source, i.message])).toEqual([
            ['xhr', 'GET example.com/a · network error'],
            ['fetch', 'GET api.open-meteo.com/v1/forecast · HTTP 503'],
            ['regional-model-worker', 'Worker Timed Out - Fallback to Standard Model']
        ]);
    });

    it('la mateixa incidència seguida dins del minut suma vegades; passat el minut, és una línia nova', () => {
        recordIncident('error', 'alerts', 'AEMET 500', 1_000);
        recordIncident('error', 'alerts', 'AEMET 500', 30_000);
        expect(getIncidents()).toHaveLength(1);
        expect(getIncidents()[0]).toMatchObject({ count: 2, at: 30_000 });
        recordIncident('error', 'alerts', 'AEMET 500', 200_000);
        expect(getIncidents()).toHaveLength(2);
    });

    it(`en guarda com a molt ${MAX_INCIDENTS}, les més noves primer, i avisa qui escolta`, () => {
        const listener = vi.fn();
        const unsubscribe = subscribeIncidents(listener);
        for (let i = 0; i < MAX_INCIDENTS + 5; i++) recordIncident('warning', 'console', `avís ${i}`);
        expect(getIncidents()).toHaveLength(MAX_INCIDENTS);
        expect(getIncidents()[0].message).toBe(`avís ${MAX_INCIDENTS + 4}`);
        expect(listener).toHaveBeenCalledTimes(MAX_INCIDENTS + 5);
        unsubscribe();
    });

    it('res no llança, encara que li arribi qualsevol cosa', () => {
        const cyclic: Record<string, unknown> = {};
        cyclic.self = cyclic;
        expect(() => {
            recordSentryEvent(null);
            recordSentryEvent('text');
            recordSentryEvent({ get level() { throw new Error('boom'); } });
            recordSentryBreadcrumb(undefined);
            recordSentryBreadcrumb({ level: 'error', data: cyclic, category: 'fetch' });
            recordIncident('error', 'x', undefined as unknown as string);
        }).not.toThrow();
    });
});
