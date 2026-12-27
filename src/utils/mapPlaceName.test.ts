// src/utils/mapPlaceName.test.ts
import { describe, it, expect } from 'vitest';
import { pickMapPlaceName, seaPointPlace, wrapLongitude, type NameCandidate } from './mapPlaceName';

const PICA = { lng: 1.398, lat: 42.667 };
const latin = (name: string, cls: string, extra: Record<string, unknown> = {}) => ({ name, name_script: 'Latin', class: cls, iso_3166_1: 'ES', ...extra });
const natural = (name: string, lng: number, lat: number, cls = 'landform', extra = {}): NameCandidate => ({ kind: 'natural', lng, lat, properties: latin(name, cls, extra) });
const town = (name: string, lng: number, lat: number, cls = 'settlement', extra = {}): NameCandidate => ({ kind: 'settlement', lng, lat, properties: latin(name, cls, extra) });
/** El mapa, en píxels per grau: 6000 és de prop (~z11,5) i 400, de lluny (~z7,5). */
const at = (pxPerDeg: number) => (lng: number, lat: number) => ({ x: lng * pxPerDeg, y: -lat * pxPerDeg });
const NEAR = at(6000);
const FAR = at(400);

describe('pickMapPlaceName', () => {
  it('tria el nom més proper al toc, amb el país en l\'idioma de l\'app', () => {
    const names = [natural('Pic Verdaguer', 1.3995, 42.6675), natural('Pica d\'Estats', 1.3981, 42.667), town('Alins', 1.325, 42.55)];
    expect(pickMapPlaceName(names, PICA, NEAR, 'ca')).toEqual({ label: 'Pica d\'Estats', name: 'Pica d\'Estats', country: 'Espanya' });
    expect(pickMapPlaceName(names, PICA, NEAR, 'en')?.country).toBe('Spain');
  });

  it('dels cims amb dos noms, el primer', () => {
    expect(pickMapPlaceName([natural('Pica d\'Estats / Pique d\'Estats', 1.398, 42.667)], PICA, NEAR, 'ca')?.label).toBe('Pica d\'Estats');
  });

  it('més enllà de 24 px, cap', () => {
    expect(pickMapPlaceName([natural('Cap de la Coma', 1.4025, 42.667)], PICA, NEAR, 'ca')).toBeNull(); // 27 px
    expect(pickMapPlaceName([natural('Cap de la Coma', 1.4015, 42.667)], PICA, NEAR, 'ca')?.label).toBe('Cap de la Coma'); // 21 px
  });

  it('amb el mapa allunyat, 24 px són molts quilòmetres: un nom que no és a prop no val', () => {
    // A 12 px, però a 3,3 km d'un poble i a 1,6 km d'un cim.
    expect(pickMapPlaceName([town('Àreu', 1.398, 42.697)], PICA, FAR, 'ca')).toBeNull();
    expect(pickMapPlaceName([natural('Montcalm', 1.418, 42.667)], PICA, FAR, 'ca')).toBeNull();
    // Tocar un poble des de lluny sí que en dona el nom.
    expect(pickMapPlaceName([town('Àreu', 1.398, 42.68)], PICA, FAR, 'ca')?.label).toBe('Àreu');
  });

  it('un barri i un llac valen; un mar, un riu, un país o una comunitat, no', () => {
    const one = (candidate: NameCandidate) => pickMapPlaceName([candidate], PICA, NEAR, 'ca')?.label ?? null;
    expect(one(town('Gràcia', PICA.lng, PICA.lat, 'settlement_subdivision'))).toBe('Gràcia');
    expect(one(natural('Estany de Sotllo', PICA.lng, PICA.lat, 'water'))).toBe('Estany de Sotllo');
    expect(one(natural('Mar Balear', PICA.lng, PICA.lat, 'sea'))).toBeNull();
    expect(one(natural('Riu Segre', PICA.lng, PICA.lat, 'river'))).toBeNull();
    expect(one(town('Espanya', PICA.lng, PICA.lat, 'country'))).toBeNull();
    expect(one(town('Catalunya', PICA.lng, PICA.lat, 'state'))).toBeNull();
  });

  it('un nom en un altre alfabet surt traduït, com a les etiquetes del mapa; en disputa, només una vegada', () => {
    const tokyo = { name: '東京', name_script: 'Han', name_en: 'Tokyo', name_es: 'Tokio', class: 'settlement', iso_3166_1: 'JP' };
    const candidate = (extra = {}): NameCandidate => ({ kind: 'settlement', ...PICA, properties: { ...tokyo, ...extra } });
    expect(pickMapPlaceName([candidate()], PICA, NEAR, 'ca')).toMatchObject({ label: 'Tokyo', country: 'Japó' });
    expect(pickMapPlaceName([candidate()], PICA, NEAR, 'es')?.label).toBe('Tokio');
    expect(pickMapPlaceName([candidate({ worldview: 'CN' })], PICA, NEAR, 'ca')).toBeNull();
    expect(pickMapPlaceName([candidate({ worldview: 'US' })], PICA, NEAR, 'ca')?.label).toBe('Tokyo');
  });

  it('sense nom o sense país conegut no falla', () => {
    expect(pickMapPlaceName([natural('', PICA.lng, PICA.lat)], PICA, NEAR, 'ca')).toBeNull();
    expect(pickMapPlaceName([natural('Tuca', PICA.lng, PICA.lat, 'landform', { iso_3166_1: undefined })], PICA, NEAR, 'ca'))
      .toEqual({ label: 'Tuca', name: 'Tuca', country: undefined });
  });
});

it('al mar, el botó no diu cap nom i Ara s\'obre amb les coordenades', () => {
  expect(seaPointPlace(41.75, 3.4512, 'Mar Mediterrània')).toEqual({ label: null, name: '41.750, 3.451', country: 'Mar Mediterrània' });
});

it('wrapLongitude: el món repetit torna entre −180 i 180', () => {
  expect(wrapLongitude(1.398)).toBe(1.398);
  expect(wrapLongitude(362.5)).toBeCloseTo(2.5);
  expect(wrapLongitude(-190)).toBeCloseTo(170);
});
