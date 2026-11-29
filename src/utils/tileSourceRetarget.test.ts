// src/utils/tileSourceRetarget.test.ts
import { describe, it, expect, vi } from 'vitest';
import { retargetTileSources, tileSourceUsesBase, type RetargetableMap } from './tileSourceRetarget';

const SAT = 'https://sat.meteotoniai.com';
const DEV = 'https://meteo-sat-proxy.tonitapias.workers.dev';

/** Un mapa amb fonts com les de Mapbox: `tiles` i setTiles() (que recarrega la font). */
function fakeMap(specs: Record<string, { tiles?: string[]; url?: string }>) {
  const sources: Record<string, { tiles?: string[]; setTiles?: (t: string[]) => void }> = {};
  for (const [id, spec] of Object.entries(specs)) {
    sources[id] = spec.tiles
      ? { tiles: spec.tiles, setTiles: vi.fn(function (this: { tiles?: string[] }, t: string[]) { this.tiles = t; }) }
      : { ...spec };
  }
  const map: RetargetableMap = {
    getStyle: () => ({ sources: Object.fromEntries(Object.keys(sources).map((id) => [id, {}])) }),
    getSource: (id) => sources[id],
  };
  return { map, sources };
}

describe('retargetTileSources', () => {
  it("passa a l'altra adreça només les fonts del worker de satèl·lit", () => {
    const { map, sources } = fakeMap({
      'ltg-src-1795968600': { tiles: [`${SAT}/lightning/v1/1795968600/{z}/{x}/{y}.png`] },
      'sat-src-1795968000': { tiles: [`${SAT}/sat/{z}/{x}/{y}.png?host=https%3A%2F%2Fapi.librewxr.net&path=%2Fv2%2Fsatellite%2F1`] },
      'rad-src-1795968000': { tiles: ['https://api.librewxr.net/v2/radar/1795968000/512/{z}/{x}/{y}/2/1_1.png'] },
      'labels-src': { url: 'mapbox://mapbox.mapbox-streets-v8' },
      'source-nasa-fires': { tiles: ['https://gibs.earthdata.nasa.gov/wms/epsg3857/best/wms.cgi?bbox={bbox-epsg-3857}'] },
    });

    expect(retargetTileSources(map, SAT, DEV)).toEqual(['ltg-src-1795968600', 'sat-src-1795968000']);
    expect(sources['ltg-src-1795968600'].tiles).toEqual([`${DEV}/lightning/v1/1795968600/{z}/{x}/{y}.png`]);
    expect(sources['sat-src-1795968000'].tiles).toEqual([`${DEV}/sat/{z}/{x}/{y}.png?host=https%3A%2F%2Fapi.librewxr.net&path=%2Fv2%2Fsatellite%2F1`]);
    expect(sources['rad-src-1795968000'].setTiles).not.toHaveBeenCalled();
    expect(sources['source-nasa-fires'].setTiles).not.toHaveBeenCalled();

    // I en acabar el bloqueig, de tornada.
    expect(retargetTileSources(map, DEV, SAT)).toEqual(['ltg-src-1795968600', 'sat-src-1795968000']);
    expect(sources['ltg-src-1795968600'].tiles).toEqual([`${SAT}/lightning/v1/1795968600/{z}/{x}/{y}.png`]);
  });

  it("no confon una adreça que només comença igual", () => {
    const { map, sources } = fakeMap({ other: { tiles: [`${SAT}.evil.example/x/{z}/{x}/{y}.png`] } });
    expect(retargetTileSources(map, SAT, DEV)).toEqual([]);
    expect(sources.other.setTiles).not.toHaveBeenCalled();
  });

  it('un mapa ja destruït (getStyle llença) no fa res', () => {
    const map: RetargetableMap = { getStyle: () => { throw new Error('Style is not done loading'); }, getSource: () => undefined };
    expect(retargetTileSources(map, SAT, DEV)).toEqual([]);
  });
});

describe('tileSourceUsesBase', () => {
  it("diu si una font demana tessel·les a l'adreça", () => {
    const { map } = fakeMap({
      'hd-meteosat-src-mtg-1': { tiles: [`${SAT}/hd/mtg/v1/1/{z}/{x}/{y}.png`] },
      'rad-src-1': { tiles: ['https://api.librewxr.net/v2/radar/1/512/{z}/{x}/{y}/2/1_1.png'] },
    });
    expect(tileSourceUsesBase(map, 'hd-meteosat-src-mtg-1', SAT)).toBe(true);
    expect(tileSourceUsesBase(map, 'hd-meteosat-src-mtg-1', DEV)).toBe(false);
    expect(tileSourceUsesBase(map, 'rad-src-1', SAT)).toBe(false);
    expect(tileSourceUsesBase(map, 'no-existeix', SAT)).toBe(false);
  });
});
