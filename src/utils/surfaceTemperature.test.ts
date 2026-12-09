import { describe, it, expect } from 'vitest';
import {
  COARSE_GLOBAL_SURFACE_TEMP_MODEL,
  RADAR_DBZ_GREY_OFFSET,
  RAIN_OVER_TEMP_LEGEND_COLORS,
  RAIN_OVER_TEMP_STOPS,
  GLOBAL_SURFACE_TEMP_MODEL,
  SURFACE_TEMP_STOPS,
  nearestValidTime,
  rainOverTempPaint,
  rainOverTempRgba,
  spatialFileUrl,
  surfaceTempColorScale,
  surfaceTempModelsFor,
  surfaceTempRgb,
  surfaceTempTiersFor,
  viewAreaDeg2
} from './surfaceTemperature';
import { getAbsoluteColor } from './temperatureColors';

const hex = (rgb: [number, number, number]) => `#${rgb.map((c) => c.toString(16).padStart(2, '0')).join('')}`;

describe('surfaceTempModelsFor', () => {
  it("a Catalunya, l'AROME HD a sobre del global", () => {
    expect(surfaceTempModelsFor(41.39, 2.17)).toEqual({
      global: GLOBAL_SURFACE_TEMP_MODEL,
      coarse: COARSE_GLOBAL_SURFACE_TEMP_MODEL,
      hd: { domain: 'meteofrance_arome_france_hd', label: 'AROME HD' }
    });
  });

  it("a Alemanya (ICON-D2, que la biblioteca encara no llegeix) i fora de tot model HD, només el global", () => {
    expect(surfaceTempModelsFor(52.52, 13.4).hd).toBeNull(); // Berlín
    expect(surfaceTempModelsFor(-33.87, 151.21).hd).toBeNull(); // Sydney
    expect(surfaceTempModelsFor(-33.87, 151.21).global.domain).toBe('ecmwf_ifs');
  });

  it('als EUA, el HRRR', () => {
    expect(surfaceTempModelsFor(39.74, -104.99).hd?.domain).toBe('ncep_hrrr_conus'); // Denver
  });
});

describe('surfaceTempTiersFor', () => {
  const models = surfaceTempModelsFor(41.39, 2.17);

  it("de prop, l'HD i el global de 9 km", () => {
    // Vista inicial del radar a l'ordinador (zoom 7): uns 7,7° × 3,3°.
    const tiers = surfaceTempTiersFor(models, [-1.7, 40.2, 6.0, 43.5]);
    expect([tiers.hd?.domain, tiers.global.domain]).toEqual(['meteofrance_arome_france_hd', 'ecmwf_ifs']);
  });

  it("al zoom 5 d'un mòbil, encara l'HD, però el global ja és el de 0,25°", () => {
    const tiers = surfaceTempTiersFor(models, [-4.2, 37.7, 8.2, 46.0]); // 12,4° × 8,3°
    expect([tiers.hd?.domain, tiers.global.domain]).toEqual(['meteofrance_arome_france_hd', 'ecmwf_ifs025']);
  });

  it("de lluny, sense l'HD (no se'n veuria el detall i serien uns 3 MB per hora)", () => {
    const tiers = surfaceTempTiersFor(models, [-15, 30, 20, 50]); // la Mediterrània occidental
    expect([tiers.hd, tiers.global.domain]).toEqual([null, 'ecmwf_ifs025']);
  });

  it('una vista girada o buida no fa àrea negativa', () => {
    expect(viewAreaDeg2([10, 40, 5, 45])).toBe(0);
  });
});

describe('nearestValidTime', () => {
  const times = ['2026-12-09T09:00Z', '2026-12-09T10:00Z', '2026-12-09T11:00Z'];
  const at = (iso: string) => Date.parse(iso) / 1000;

  it("l'hora del model més propera al fotograma", () => {
    expect(nearestValidTime(times, at('2026-12-09T10:20Z'))).toBe('2026-12-09T10:00Z');
    expect(nearestValidTime(times, at('2026-12-09T10:40Z'))).toBe('2026-12-09T11:00Z');
  });

  it('cap si el fotograma queda a més d’una hora i mitja de la passada', () => {
    expect(nearestValidTime(times, at('2026-12-09T07:00Z'))).toBeNull();
    expect(nearestValidTime(times, at('2026-12-09T12:20Z'))).toBe('2026-12-09T11:00Z');
    expect(nearestValidTime(times, at('2026-12-09T12:40Z'))).toBeNull();
  });
});

describe('spatialFileUrl', () => {
  it('passada i hora en el format del dipòsit', () => {
    expect(spatialFileUrl('meteofrance_arome_france_hd', '2026-12-09T09:00:00Z', '2026-12-09T16:00Z'))
      .toBe('https://openmeteo.s3.amazonaws.com/data_spatial/meteofrance_arome_france_hd/2026/12/09/0900Z/2026-12-09T1600.om');
  });
});

describe('colors', () => {
  it("al centre de cada banda, el color net de la paleta de l'app", () => {
    [-10, 0, 8.5, 16, 23, 29, 36].forEach((c) => expect(hex(surfaceTempRgb(c))).toBe(getAbsoluteColor(c)));
  });

  it('enganxats als extrems', () => {
    const first = SURFACE_TEMP_STOPS[0];
    const last = SURFACE_TEMP_STOPS[SURFACE_TEMP_STOPS.length - 1];
    expect(hex(surfaceTempRgb(first.celsius - 20))).toBe(first.color);
    expect(hex(surfaceTempRgb(last.celsius + 20))).toBe(last.color);
  });

  it("l'escala de la biblioteca: un color cada mig grau", () => {
    const scale = surfaceTempColorScale();
    expect(scale.type).toBe('rgba');
    expect(scale.colors).toHaveLength((scale.max - scale.min) / 0.5);
    expect(scale.colors.every((c) => c[3] === 1)).toBe(true);
  });
});

describe('pluja sobre la temperatura', () => {
  it('el gris de les tessel·les dona els dBZ', () => {
    const [r, , , offset] = rainOverTempPaint()['raster-color-mix'];
    const dbz = (grey: number) => r * (grey / 255) + offset;
    expect(dbz(54)).toBeCloseTo(20);
    expect(dbz(RADAR_DBZ_GREY_OFFSET)).toBeCloseTo(0);
  });

  it('blanc cada cop més opac fins a la pluja forta, i després rosa i magenta', () => {
    expect(rainOverTempRgba(0)[3]).toBe(0);
    const whites = [12, 22, 32, 38].map(rainOverTempRgba);
    whites.forEach(([r, g, b]) => expect([r, g, b]).toEqual([255, 255, 255]));
    whites.slice(1).forEach((c, i) => expect(c[3]).toBeGreaterThan(whites[i][3]));
    const [r, g, b] = rainOverTempRgba(52);
    expect(g).toBeLessThan(r);
    expect(g).toBeLessThan(b);
    expect(rainOverTempRgba(90)).toEqual(RAIN_OVER_TEMP_STOPS[RAIN_OVER_TEMP_STOPS.length - 1].rgba);
  });

  it('la llegenda té els 13 passos de 5 a 65 dBZ de les altres paletes', () => {
    expect(RAIN_OVER_TEMP_LEGEND_COLORS).toHaveLength(13);
    expect(RAIN_OVER_TEMP_LEGEND_COLORS[1]).toBe('rgba(255,255,255,0.38)');
  });
});
