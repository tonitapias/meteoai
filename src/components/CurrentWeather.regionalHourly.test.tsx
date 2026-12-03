// El botó de la previsió hora a hora del model d'alta resolució (targeta d'Ara). Abans era una càpsula verda que només
// deia "AROME HD", igual que les etiquetes d'estat, i no semblava un botó: ara diu què obre, amb el model i la resolució
// que es fan servir de debò a sota, en l'idioma de l'app.
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import CurrentWeather from './CurrentWeather';
import type { ExtendedWeatherData } from '../types/weatherLogicTypes';
import { REGIONAL_MODELS, type RegionalModel } from '../constants/regionalModels';
import type { Language } from '../translations';

vi.mock('./WeatherIcons', () => ({
    getWeatherIcon: () => <div data-testid="weather-icon" />,
}));

const data = {
    current: {
        temperature_2m: 12, apparent_temperature: 11, weather_code: 0, relative_humidity_2m: 60, wind_speed_10m: 5,
        time: '2026-12-02T23:00', is_day: 0, precipitation: 0, wind_gusts_10m: 10, source: 'AROME HD',
    },
    daily: { time: ['2026-12-02'], temperature_2m_max: [15], temperature_2m_min: [6] },
    hourly: { time: [], temperature_2m: [] },
    location: { name: 'Girona', latitude: 41.98, longitude: 2.82, country: 'ES' },
    utc_offset_seconds: 3600,
} as unknown as ExtendedWeatherData;

const model = (id: RegionalModel['id']) => REGIONAL_MODELS.find(m => m.id === id)!;

const renderCard = (lang: Language, activeRegionalModel: RegionalModel | null, onShowRegionalModel = () => {}, weatherData = data) => render(
    <CurrentWeather
        data={weatherData} effectiveCode={0} unit="C" lang={lang} isFavorite={false} onToggleFavorite={() => {}}
        onShowRadar={() => {}} onShowRegionalModel={onShowRegionalModel} aqiData={null}
        activeRegionalModel={activeRegionalModel} compact hideRadarButton
    />
);

describe('CurrentWeather → botó de la previsió hora a hora (model d\'alta resolució)', () => {
    it('diu què obre i, a sota, el model i la resolució; obre un diàleg', () => {
        const open = vi.fn();
        renderCard('ca', model('AROME_HD'), open);
        const button = screen.getByRole('button', { name: 'Hora a hora AROME HD · 1,5 km' });
        expect(button.getAttribute('aria-haspopup')).toBe('dialog');
        expect(button.getAttribute('type')).toBe('button');
        fireEvent.click(button);
        expect(open).toHaveBeenCalledTimes(1);
    });

    it('en els quatre idiomes, amb la xifra de la resolució a la manera de cada idioma', () => {
        const cases: Array<[Language, string]> = [
            ['ca', 'Hora a hora AROME HD · 1,5 km'],
            ['es', 'Hora a hora AROME HD · 1,5 km'],
            ['en', 'Hour by hour AROME HD · 1.5 km'],
            ['fr', 'Heure par heure AROME HD · 1,5 km'],
        ];
        for (const [lang, name] of cases) {
            const { unmount } = renderCard(lang, model('AROME_HD'));
            expect(screen.getByRole('button', { name })).toBeTruthy();
            unmount();
        }
    });

    it('el model i la resolució són els del model actiu, no fixos (HRRR, 3 km, sense ",0")', () => {
        renderCard('ca', model('HRRR'));
        expect(screen.getByRole('button', { name: 'Hora a hora HRRR · 3 km' })).toBeTruthy();
    });

    it('no fa servir el verd ni les majúscules de les etiquetes d\'estat, i porta la fletxa', () => {
        renderCard('ca', model('AROME_HD'));
        const button = screen.getByRole('button', { name: /Hora a hora/ });
        expect(button.className).not.toMatch(/emerald|uppercase|tracking-widest/);
        expect(button.className).toContain('min-h-[48px]');
        expect(button.className).toContain('focus-visible:ring-2');
        expect(button.querySelector('svg.lucide-chevron-right')).not.toBeNull();
    });

    it('l\'estrella també fa com a mínim 44 px i té el focus visible', () => {
        renderCard('ca', model('AROME_HD'));
        const star = screen.getByRole('button', { name: 'Afegir als favorits' });
        expect(star.className).toContain('h-11');
        expect(star.className).toContain('focus-visible:ring-2');
    });

    // Auditoria d'Ara del 03/12/2026: l'estrella al costat de «Hora a hora» semblava que marqués el model.
    it("l'estrella no fa parella amb el botó del model: és al grup del lloc, a dalt de la targeta", () => {
        renderCard('ca', model('AROME_HD'));
        const star = screen.getByRole('button', { name: 'Afegir als favorits' });
        const hd = screen.getByRole('button', { name: /Hora a hora/ });
        expect(hd.parentElement).not.toContainElement(star);
        expect(screen.getByRole('group', { name: 'Aquest lloc' })).toContainElement(star);
    });

    it('sense model actiu (la previsió surt dels globals), no hi ha botó i la capçalera diu "Model global"', () => {
        const globalData = { ...data, current: { ...data.current, source: 'ECMWF' } } as ExtendedWeatherData;
        renderCard('ca', null, () => {}, globalData);
        expect(screen.queryByRole('button', { name: /Hora a hora/ })).toBeNull();
        expect(screen.getByText('Model global')).toBeTruthy();
    });
});
