// src/services/geocodingService.test.ts
// El municipi d'un punt del mapa (reverseMunicipality), amb respostes com les del servei de debò (27/12/2026).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { reverseGeocode, reverseMunicipality } from './geocodingService';

const answer = (body: unknown, status = 200) =>
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const COSTA_BRAVA = {
  city: '', locality: 'Exclusive economic zone of Spain', principalSubdivision: '', countryName: '',
  localityInfo: { informative: [
    { name: 'mar Mediterrània', description: 'mar entre Àfrica, Àsia i Europa' },
    { name: 'Exclusive economic zone of Spain', description: 'economic zone exclusive to Spain' },
    { name: 'Etc/GMT', description: 'fus horari' },
  ] },
};
const CANARIES_ES = {
  city: '', locality: 'África', principalSubdivision: '', countryName: '',
  localityInfo: { informative: [
    { name: 'océano Atlántico', description: 'océano que separa a América de Europa y África' },
    { name: 'África', description: 'continente en los hemisferios norte y sur de la Tierra' },
  ] },
};

describe('reverseMunicipality', () => {
  it('el municipi i el país', async () => {
    answer({ city: 'Alins', locality: 'Alins', principalSubdivision: 'Catalunya', countryName: 'Espanya' });
    expect(await reverseMunicipality(42.667, 1.398, 'ca')).toEqual({ city: 'Alins', country: 'Espanya' });
  });

  it('mar endins no hi ha país: el nom del mar, mai la zona econòmica ni el continent', async () => {
    answer(COSTA_BRAVA);
    expect(await reverseMunicipality(41.75, 3.45, 'ca')).toEqual({ city: 'Mar Mediterrània', country: 'Al mar', atSea: true });
    answer(CANARIES_ES);
    expect(await reverseMunicipality(27.2, -16.3, 'es')).toEqual({ city: 'Océano Atlántico', country: 'En el mar', atSea: true });
  });

  it('mar endins sense el nom del mar, «Al mar»', async () => {
    answer({ city: '', locality: 'English offshore region', principalSubdivision: '', countryName: '' });
    expect(await reverseMunicipality(56, 3, 'ca')).toEqual({ city: 'Al mar', country: 'Al mar', atSea: true });
  });

  it('sense municipi, la localitat', async () => {
    answer({ city: '', locality: 'Nova Suàbia', principalSubdivision: '', countryName: 'Antàrtida' });
    expect(await reverseMunicipality(-80, 20, 'ca')).toEqual({ city: 'Nova Suàbia', country: 'Antàrtida' });
  });

  it('si el servei no respon, cap nom', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    answer({}, 503);
    expect(await reverseMunicipality(42, 2, 'ca')).toBeNull();
  });
});

it('reverseGeocode amb el GPS mar endins: el nom del mar, i «Al mar» en lloc de «Local»', async () => {
  answer(COSTA_BRAVA);
  expect(await reverseGeocode(41.75, 3.45, 'ca')).toEqual({ city: 'Mar Mediterrània', country: 'Al mar', atSea: true });
});

it('reverseGeocode continua donant un nom de reserva si el servei no respon', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  answer({}, 503);
  expect(await reverseGeocode(42, 2)).toEqual({ city: 'Ubicació actual', country: 'Local' });
});
