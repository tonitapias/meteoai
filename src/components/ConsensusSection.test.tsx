import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import ConsensusSection from './ConsensusSection';
import { REGIONAL_TEMP_FLAG_KEY } from '../constants/regionalModels';
import type { ExtendedWeatherData } from '../types/weatherLogicTypes';

const N = 10;
const times = Array.from({ length: N }, (_, i) => `2026-12-03T${String(10 + i).padStart(2, '0')}:00`);
const HD_GUSTS = [12, 25, 33, 38, 30, 12, 12, 12, 12, 12];
const GFS_GUSTS = [12, 14, 12, 27, 20, 12, 12, 12, 12, 12];

// De dia, ventós i tapat: la temperatura no es corregeix per inversió. Les ratxes no es corregeixen mai.
const row = (temp: number, gusts: number | null) => ({
    temperature_2m: temp, wind_gusts_10m: gusts, precipitation: 0, wind_speed_10m: 20, cloud_cover_low: 100, is_day: 1,
});

const weather = (opts: { lat?: number; lon?: number; regional?: boolean; offline?: boolean } = {}) => ({
    current: { time: '2026-12-03T10:15', temperature_2m: 10, wind_speed_10m: 20, is_day: 1, source: opts.regional === false ? 'ECMWF' : 'AROME HD' },
    hourly: {
        time: times,
        temperature_2m: times.map(() => 10),
        wind_gusts_10m: HD_GUSTS,
        precipitation: times.map(() => 0),
        wind_speed_10m: times.map(() => 20),
        cloud_cover_low: times.map(() => 100),
        is_day: times.map(() => 1),
        [REGIONAL_TEMP_FLAG_KEY]: times.map(() => (opts.regional === false ? null : 1)),
    },
    daily: { time: ['2026-12-03'] },
    hourlyComparison: {
        ecmwf: times.map(() => row(9, 8)),
        gfs: times.map((_, i) => row(11, GFS_GUSTS[i])),
        icon: times.map(() => row(10, 10)),
        aifs: times.map(() => row(10, null)),
    },
    location: { name: 'Tortosa', latitude: opts.lat ?? 40.81, longitude: opts.lon ?? 0.52 },
    ...(opts.offline ? { offlineSnapshot: { savedAt: 1, issuedAt: '2026-12-03T09:00', distanceKm: null } } : {}),
} as unknown as ExtendedWeatherData);

describe('ConsensusSection → «Què hi veu l\'HD»', () => {
    afterEach(() => { cleanup(); vi.restoreAllMocks(); });

    it('amb AROME HD (Tortosa): la comparació surt de la previsió que ja hi ha, sense cap petició', () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch');
        render(<ConsensusSection weatherData={weather()} lang="ca" />);
        expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('AROME HD hi veu ratxes més fortes que els models globals');
        expect(screen.getByText('fins dj 19 h')).toBeTruthy();
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('amb la previsió desada (sense connexió) també hi és', () => {
        render(<ConsensusSection weatherData={weather({ offline: true })} lang="ca" />);
        expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('AROME HD hi veu ratxes més fortes que els models globals');
    });

    it('fora de cap malla HD (Buenos Aires): la targeta que ho diu', () => {
        render(<ConsensusSection weatherData={weather({ lat: -34.6, lon: -58.4, regional: false })} lang="ca" />);
        expect(screen.getByText("Què hi veu l'alta resolució")).toBeTruthy();
        expect(screen.getByText('Cobertura Global')).toBeTruthy();
    });

    it('amb AROME però sense dades del regional a l\'hora d\'ara: comparació no disponible', () => {
        render(<ConsensusSection weatherData={weather({ regional: false })} lang="ca" />);
        expect(screen.getByText('Comparació No Disponible')).toBeTruthy();
    });
});
