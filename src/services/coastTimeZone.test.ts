// src/services/coastTimeZone.test.ts
// L'hora d'un punt del mar: la de la costa més propera, i no la nàutica que hi dona Open-Meteo.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { coastProbePoints, nearestCoastZone, withPlaceTimeZone } from './coastTimeZone';

const NAUTICAL = Array<string>(8).fill('Etc/GMT');
const ring = (...zones: string[]) => [...zones, ...NAUTICAL].slice(0, 8);

describe('nearestCoastZone', () => {
  it('mana l\'anell més proper que toca terra, encara que més enllà n\'hi hagi més d\'una altra', () => {
    // Davant de Galícia: a 80 km ja hi ha la costa; Portugal, amb una hora menys, és més lluny.
    expect(nearestCoastZone([...NAUTICAL, ...ring('Europe/Madrid'), ...ring('Europe/Lisbon', 'Europe/Lisbon', 'Europe/Madrid'), ...NAUTICAL])).toBe('Europe/Madrid');
  });

  it('en un mateix anell, la que surt més vegades', () => {
    expect(nearestCoastZone(ring('Africa/Casablanca', 'Europe/Madrid', 'Europe/Madrid'))).toBe('Europe/Madrid');
  });

  it('a alta mar no n\'hi ha cap', () => {
    expect(nearestCoastZone([...NAUTICAL, ...Array<string>(8).fill('Etc/GMT+2')])).toBeNull();
    expect(nearestCoastZone([undefined, null, ''])).toBeNull();
  });
});

describe('coastProbePoints', () => {
  it('vuit punts per anell, a la distància que toca', () => {
    const points = coastProbePoints(41.75, 3.45);
    expect(points).toHaveLength(32);
    expect(points[0].lat).toBeCloseTo(41.75 + 40 / 111.2, 3); // al nord, 40 km
    expect(points[0].lon).toBeCloseTo(3.45, 5);
  });

  it('no surt del mapa: ni passat el meridià 180 ni a tocar del pol', () => {
    for (const { lat, lon } of [...coastProbePoints(-17, 179.9), ...coastProbePoints(89.5, 0)]) {
      expect(Math.abs(lat)).toBeLessThanOrEqual(89);
      expect(Math.abs(lon)).toBeLessThanOrEqual(180);
    }
  });
});

describe('withPlaceTimeZone', () => {
  // Cada test, un punt diferent: el mòdul recorda els que ja ha preguntat.
  let lat = 10;
  beforeEach(() => { lat += 1; });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const coastAnswers = (zones: string[], status = 200) => {
    const fetchMock = vi.fn(async (url: string) => {
      void url;
      return new Response(JSON.stringify(zones.map((timezone) => ({ timezone }))), { status });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };
  /** Open-Meteo: amb 'auto', la zona del punt; amb una de demanada, aquella. */
  const openMeteo = (pointZone: string) => vi.fn(async (timezone: string) => ({ timezone: timezone === 'auto' ? pointZone : timezone }));

  it('a terra, una sola petició, com sempre', async () => {
    const coast = coastAnswers([]);
    const request = openMeteo('Europe/Madrid');
    expect(await withPlaceTimeZone(lat, 2, request)).toEqual({ timezone: 'Europe/Madrid' });
    expect(request.mock.calls).toEqual([['auto']]);
    expect(coast).not.toHaveBeenCalled();
  });

  it('al mar, les dades es tornen a demanar amb l\'hora de la costa', async () => {
    coastAnswers(ring('Europe/Madrid'));
    const request = openMeteo('Etc/GMT');
    expect(await withPlaceTimeZone(lat, 2, request)).toEqual({ timezone: 'Europe/Madrid' });
    expect(request.mock.calls).toEqual([['auto'], ['Europe/Madrid']]);
  });

  it('la previsió, la qualitat de l\'aire i el model regional comparteixen la resposta; després ja va a la primera', async () => {
    const coast = coastAnswers(ring('Europe/Madrid'));
    const results = await Promise.all([openMeteo('Etc/GMT'), openMeteo('Etc/GMT')].map((request) => withPlaceTimeZone(lat, 2, request)));
    expect(results).toEqual([{ timezone: 'Europe/Madrid' }, { timezone: 'Europe/Madrid' }]);
    const later = openMeteo('Etc/GMT');
    await withPlaceTimeZone(lat, 2, later);
    expect(later.mock.calls).toEqual([['Europe/Madrid']]);
    expect(coast).toHaveBeenCalledTimes(1);
  });

  it('a alta mar queda l\'hora nàutica, sense repetir la petició', async () => {
    coastAnswers([...NAUTICAL]);
    const request = openMeteo('Etc/GMT+2');
    expect(await withPlaceTimeZone(lat, -30, request)).toEqual({ timezone: 'Etc/GMT+2' });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('si no se sap la costa, la nàutica per a tothom, i al cap d\'un minut es torna a provar', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    coastAnswers([], 503);
    expect(await withPlaceTimeZone(lat, 2, openMeteo('Etc/GMT'))).toEqual({ timezone: 'Etc/GMT' });
    const coast = coastAnswers(ring('Europe/Madrid'));
    expect(await withPlaceTimeZone(lat, 2, openMeteo('Etc/GMT'))).toEqual({ timezone: 'Etc/GMT' });
    expect(coast).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    expect(await withPlaceTimeZone(lat, 2, openMeteo('Etc/GMT'))).toEqual({ timezone: 'Europe/Madrid' });
  });

  it('si falla la petició, l\'error arriba com sempre', async () => {
    await expect(withPlaceTimeZone(lat, 2, async () => { throw new Error('Failed to fetch'); })).rejects.toThrow('Failed to fetch');
  });
});
