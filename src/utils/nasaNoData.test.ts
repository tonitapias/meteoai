// clearNoData: el negre sense dades de la Foto NASA es torna transparent, i el mar fosc no. Tessel·les sintètiques amb
// els valors mesurats a les reals (30-11-2026): negre 0–3, soroll del JPEG a tocar de la vora fins a 11, mar obert
// fosc (0, 0, 10) al Pacífic sud a z1.
import { describe, it, expect } from 'vitest';
import { clearNoData, EDGE_OPAQUE, NOISE_MAX } from './nasaNoData';

type Rgb = [number, number, number];

const tile = (width: number, height: number, paint: (x: number, y: number) => Rgb) => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = paint(x, y);
      data.set([r, g, b, 255], (y * width + x) * 4);
    }
  }
  return data;
};
const alphaAt = (data: Uint8ClampedArray, width: number, x: number, y: number) => data[(y * width + x) * 4 + 3];
const CLOUD: Rgb = [210, 215, 220];
const BLACK: Rgb = [0, 0, 0];

describe('clearNoData', () => {
  it('una foto sense negre no es toca, encara que tingui mar molt fosc i algun píxel negre solt', () => {
    const data = tile(32, 32, (x, y) => {
      if ((x === 5 && y === 5) || (x >= 20 && x <= 21 && y >= 20 && y <= 21)) return [0, 0, 2]; // negre solt i 2×2
      return x < 16 ? [0, 0, 10] : CLOUD; // mar del Pacífic sud
    });
    const before = data.slice();

    expect(clearNoData(data, 32, 32)).toBe('none');
    expect(data).toEqual(before);
  });

  it('una tessel·la negra del tot (la nit polar als zooms baixos) o transparent: "all"', () => {
    expect(clearNoData(tile(16, 16, (x, y) => [(x + y) % 4, 0, 0]), 16, 16)).toBe('all');
    expect(clearNoData(new Uint8ClampedArray(16 * 16 * 4), 16, 16)).toBe('all');
  });

  it('la nit polar es torna transparent, amb el soroll del JPEG de la vora, i els núvols de sota queden opacs', () => {
    // Files 0–39 negres, 40–43 amb soroll (4–11, com a la vora real), de la 44 avall núvols.
    const data = tile(32, 64, (x, y) => {
      if (y < 40) return BLACK;
      if (y < 44) return [(x * 7 + y) % 12, 0, (x + y) % 9];
      return CLOUD;
    });

    expect(clearNoData(data, 32, 64)).toBe('some');
    for (let x = 0; x < 32; x++) {
      expect(alphaAt(data, 32, x, 0)).toBe(0);
      expect(alphaAt(data, 32, x, 39)).toBe(0);
      expect(alphaAt(data, 32, x, 42)).toBe(0); // soroll connectat al negre
      expect(alphaAt(data, 32, x, 44)).toBe(255); // núvol a tocar: prou clar per quedar opac
      expect(alphaAt(data, 32, x, 63)).toBe(255);
    }
  });

  it('la vora fosca (el crepuscle) s\'esvaeix en dos píxels i prou', () => {
    const level = 26;
    const data = tile(32, 32, (x) => (x < 16 ? BLACK : [0, Math.round(level / 2), level]));

    clearNoData(data, 32, 32);

    const fade = Math.round((255 * (level - NOISE_MAX)) / (EDGE_OPAQUE - NOISE_MAX));
    expect(alphaAt(data, 32, 15, 10)).toBe(0);
    expect(alphaAt(data, 32, 16, 10)).toBe(fade);
    expect(alphaAt(data, 32, 17, 10)).toBe(fade);
    expect(alphaAt(data, 32, 18, 10)).toBe(255);
  });

  it('el mar gairebé negre que toca la nit polar també marxa (és el crepuscle), el de més lluny no', () => {
    // Negre a l'esquerra; després mar gairebé negre (10); una franja de mar més clar (30); i torna el mar de 10.
    const data = tile(40, 16, (x) => (x < 10 ? BLACK : x < 20 ? [0, 0, 10] : x < 25 ? [0, 0, 30] : [0, 0, 10]));

    clearNoData(data, 40, 16);

    expect(alphaAt(data, 40, 19, 8)).toBe(0);
    expect(alphaAt(data, 40, 24, 8)).toBe(255);
    expect(alphaAt(data, 40, 30, 8)).toBe(255); // no hi arriba: el mar de 30 fa de tallafoc
  });

  it('el negre que arriba a la vora de la tessel·la (i continua a la del costat) no hi deixa una línia', () => {
    const data = tile(32, 32, (x) => (x < 2 ? BLACK : CLOUD));

    expect(clearNoData(data, 32, 32)).toBe('some');
    expect(alphaAt(data, 32, 0, 16)).toBe(0);
    expect(alphaAt(data, 32, 1, 16)).toBe(0);
    expect(alphaAt(data, 32, 2, 16)).toBe(255);
  });

  it('no puja mai l\'alfa d\'un píxel que ja era translúcid', () => {
    const data = tile(16, 16, (x) => (x < 8 ? BLACK : [0, 10, 20]));
    data[(4 * 16 + 9) * 4 + 3] = 10;

    clearNoData(data, 16, 16);

    expect(alphaAt(data, 16, 9, 4)).toBe(10);
  });
});
