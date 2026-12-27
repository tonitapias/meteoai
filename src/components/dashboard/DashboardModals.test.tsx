// src/components/dashboard/DashboardModals.test.tsx
// El radar i el vent reben el lloc consultat i el seu fus: sense el fus, el mapa diria les hores del dispositiu.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { DashboardModals } from './DashboardModals';
import { TRANSLATIONS } from '../../translations';

const ctx = vi.hoisted(() => ({
  weatherData: {} as Record<string, unknown>, modals: {} as Record<string, unknown>, sharedPlace: null as unknown, favorite: false,
  actions: {} as Record<string, (...args: unknown[]) => void>
}));
vi.mock('../../context/AppContext', () => ({
  useAppContext: () => ({
    state: { weatherData: ctx.weatherData, aqiData: null, calculations: {}, sharedPlace: ctx.sharedPlace, loading: false },
    actions: new Proxy({}, { get: (_, name: string) => ctx.actions[name] ?? (() => {}) }), flags: { lang: 'ca', isFavorite: () => ctx.favorite }, t: TRANSLATIONS.ca
  }),
  useModals: () => ctx.modals
}));
vi.mock('../RadarModal', () => ({
  default: (props: Record<string, unknown>) => (
    <>
      <output data-testid="radar">{JSON.stringify(props)}</output>
      <button onClick={() => (props.onOpenPlace as (place: unknown) => void)({ lat: 42.667, lon: 1.398, name: "Pica d'Estats", country: 'Espanya' })}>previsió</button>
    </>
  )
}));
vi.mock('../WindModal', () => ({ default: () => null }));

// Tancats, com els deixa useViewState: sense el null, aquests dos s'obren sense dades i, si es carreguen abans que el radar, fallen.
const CLOSED = { selectedDayIndex: null, planetModal: null };

describe('DashboardModals', () => {
  it('obre el radar i el vent al lloc consultat, amb el seu fus', async () => {
    ctx.weatherData = { location: { latitude: 34.73, longitude: -92.23 }, timezone: 'America/Chicago', utc_offset_seconds: -21600 };
    for (const [modals, initialView] of [[{ showRadar: true }, 'radar'], [{ showWindMap: true }, 'wind']] as const) {
      ctx.modals = { ...CLOSED, ...modals };
      const { unmount } = render(<DashboardModals />);
      expect(JSON.parse((await screen.findByTestId('radar')).textContent ?? '')).toEqual({
        lat: 34.73, lon: -92.23, initialView, timezone: 'America/Chicago', utcOffsetSec: -21600
      });
      unmount();
    }
  });
});

describe('la previsió d\'un punt del mapa', () => {
  const vic = { name: 'Vic', latitude: 41.93012, longitude: 2.25486, country: 'Espanya', origin: 'consulted' };
  const actions = { addRecent: vi.fn(), fetchWeatherByCoords: vi.fn(), setShowWindModal: vi.fn() };
  const open = async (modals: Record<string, unknown> = {}) => {
    ctx.modals = { ...CLOSED, showRadar: true, ...modals };
    render(<DashboardModals />);
    fireEvent.click(await screen.findByRole('button', { name: 'previsió' }));
  };

  beforeEach(() => {
    ctx.weatherData = { location: { latitude: 41.93, longitude: 2.25 } };
    ctx.sharedPlace = vic;
    ctx.favorite = false;
    Object.values(actions).forEach((fn) => fn.mockReset());
    ctx.actions = actions;
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  });

  it('obre el lloc des de dalt, i el d\'on es ve queda el primer dels recents', async () => {
    await open();
    expect(actions.addRecent).toHaveBeenCalledWith({ name: 'Vic', latitude: 41.93012, longitude: 2.25486, country: 'Espanya' });
    expect(actions.fetchWeatherByCoords).toHaveBeenCalledWith(42.667, 1.398, "Pica d'Estats", 'Espanya');
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it('la posició del GPS hi queda a ~1 km', async () => {
    ctx.sharedPlace = { ...vic, origin: 'gps' };
    await open();
    expect(actions.addRecent).toHaveBeenCalledWith({ name: 'Vic', latitude: 41.93, longitude: 2.25, country: 'Espanya' });
  });

  it('un favorit no hi entra: ja té la seva llista', async () => {
    ctx.favorite = true;
    await open();
    expect(actions.addRecent).not.toHaveBeenCalled();
    expect(actions.fetchWeatherByCoords).toHaveBeenCalledTimes(1);
  });

  it('amb el mapa a sobre del detall del vent, primer es tanca el detall i el lloc es carrega quan l\'historial ja ha tornat', async () => {
    await open({ showWindModal: true });
    expect(actions.setShowWindModal).toHaveBeenCalledWith(false);
    expect(actions.fetchWeatherByCoords).not.toHaveBeenCalled();
    fireEvent.popState(window);
    expect(actions.fetchWeatherByCoords).toHaveBeenCalledTimes(1);
    fireEvent.popState(window);
    expect(actions.fetchWeatherByCoords).toHaveBeenCalledTimes(1);
  });
});
