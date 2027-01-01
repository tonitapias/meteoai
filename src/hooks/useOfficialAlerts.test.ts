import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';

const getAllOfficialAlerts = vi.fn();
vi.mock('../services/alertsApi', () => ({ getAllOfficialAlerts: (...args: unknown[]) => getAllOfficialAlerts(...args) }));

import { ALERTS_RETRY_MS, clearOfficialAlertsCache, useOfficialAlerts } from './useOfficialAlerts';

const DOWN = { alerts: [], unavailable: ['aemet'] };
const ALERT = { id: 'a', event: 'Vent' };
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

describe('useOfficialAlerts: quan la font del lloc no respon', () => {
    beforeEach(() => { vi.useFakeTimers(); clearOfficialAlertsCache(); getAllOfficialAlerts.mockReset(); });
    afterEach(() => { vi.useRealTimers(); });

    it("ho diu, i ho torna a provar fins que respon", async () => {
        getAllOfficialAlerts.mockResolvedValueOnce(DOWN).mockResolvedValueOnce({ alerts: [ALERT], unavailable: [] });
        const { result } = renderHook(() => useOfficialAlerts(39.47, -0.38, 'ca', 'Europe/Madrid'));
        await advance(500);
        expect(result.current).toEqual({ alerts: [], unavailableSource: 'aemet' });

        await advance(ALERTS_RETRY_MS);
        expect(result.current).toEqual({ alerts: [ALERT], unavailableSource: null });

        await advance(10 * ALERTS_RETRY_MS);
        expect(getAllOfficialAlerts).toHaveBeenCalledTimes(2);
    });

    it("una font que no és la del lloc no surt ni es torna a provar (Perpinyà i AEMET)", async () => {
        getAllOfficialAlerts.mockResolvedValue(DOWN);
        const { result } = renderHook(() => useOfficialAlerts(42.7, 2.9, 'ca', 'Europe/Paris'));
        await advance(500 + 5 * ALERTS_RETRY_MS);
        expect(result.current.unavailableSource).toBeNull();
        expect(getAllOfficialAlerts).toHaveBeenCalledTimes(1);
    });

    it("en canviar de lloc, la font del lloc d'abans deixa de sortir de seguida, i no es torna a provar", async () => {
        getAllOfficialAlerts.mockResolvedValueOnce(DOWN).mockResolvedValue({ alerts: [], unavailable: [] });
        const { result, rerender } = renderHook(
            ({ lat, lon, tz }) => useOfficialAlerts(lat, lon, 'ca', tz),
            { initialProps: { lat: 39.47, lon: -0.38, tz: 'Europe/Madrid' } }
        );
        await advance(500);
        expect(result.current.unavailableSource).toBe('aemet');

        rerender({ lat: 52.52, lon: 13.4, tz: 'Europe/Berlin' });
        expect(result.current.unavailableSource).toBeNull();
        await advance(500 + 2 * ALERTS_RETRY_MS);
        expect(getAllOfficialAlerts.mock.calls.map(([lat]) => lat)).toEqual([39.47, 52.52]);
    });

    it('la franja i el detall del dia comparteixen la consulta', async () => {
        getAllOfficialAlerts.mockResolvedValue({ alerts: [ALERT], unavailable: [] });
        renderHook(() => useOfficialAlerts(39.47, -0.38, 'ca', 'Europe/Madrid'));
        renderHook(() => useOfficialAlerts(39.47, -0.38, 'ca'));
        await advance(500);
        expect(getAllOfficialAlerts).toHaveBeenCalledTimes(1);
    });
});
