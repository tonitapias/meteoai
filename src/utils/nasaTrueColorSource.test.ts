// La font de la Foto NASA: baixa la tessel·la del worker de satèl·lit i, si arriba prou lluny de l'equador, en treu el
// negre sense dades. jsdom no té canvas ni createImageBitmap: són falsos, amb píxels de veritat per a clearNoData.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const satProxy = vi.hoisted(() => ({
  base: 'https://sat.example',
  listeners: new Set<(from: string, to: string) => void>(),
  recheck: vi.fn(),
}));
vi.mock('../services/satProxyBase', () => ({
  satProxyBase: () => satProxy.base,
  recheckSatProxy: satProxy.recheck,
  onSatProxyBaseChange: (listener: (from: string, to: string) => void) => {
    satProxy.listeners.add(listener);
    return () => { satProxy.listeners.delete(listener); };
  },
}));

import { createNasaTrueColorSource, mayHaveNoData, NASA_TRUECOLOR_MAXZOOM } from './nasaTrueColorSource';

const SIZE = 8;
const rgbaTile = (paint: (x: number, y: number) => number) => {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const v = paint(x, y);
      data.set([v, v, v, 255], (y * SIZE + x) * 4);
    }
  }
  return data;
};

/** fetch, createImageBitmap i el canvas falsos; `pixels` és el que el canvas en llegirà. */
const stubTile = (pixels: Uint8ClampedArray, response: Partial<Response> = { ok: true, status: 200 }) => {
  const blob = new Blob(['jpeg']);
  const fetchMock = vi.fn(async () => ({ blob: async () => blob, ...response }) as Response);
  vi.stubGlobal('fetch', fetchMock);
  const bitmap = { width: SIZE, height: SIZE, close: vi.fn() };
  vi.stubGlobal('createImageBitmap', vi.fn(async () => bitmap));
  const imageData = { width: SIZE, height: SIZE, data: pixels };
  const ctx = { drawImage: vi.fn(), getImageData: vi.fn(() => imageData) };
  const getContext = vi.fn(() => ctx);
  const realCreate = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
    if (tag !== 'canvas') return realCreate(tag);
    return { width: 0, height: 0, getContext } as unknown as HTMLCanvasElement;
  }) as typeof document.createElement);
  return { fetchMock, bitmap, imageData, ctx, getContext };
};

const signal = () => new AbortController().signal;
// Fila de tessel·les a z7 amb Barcelona (41,4° N) i a z6 amb Dinamarca (55,8–58,8° N).
const BCN = { z: 7, x: 64, y: 47 };
const DENMARK = { z: 6, x: 33, y: 19 };

describe('mayHaveNoData', () => {
  it('només les tessel·les que arriben més enllà de ±45°', () => {
    expect(mayHaveNoData(1, 0)).toBe(true); // 0–85° N
    expect(mayHaveNoData(1, 1)).toBe(true); // 0–85° S
    expect(mayHaveNoData(2, 1)).toBe(true); // 0–66,5° N
    expect(mayHaveNoData(3, 3)).toBe(false); // 0–41° N
    expect(mayHaveNoData(3, 4)).toBe(false); // 0–41° S
    expect(mayHaveNoData(3, 5)).toBe(true); // 41–66,5° S
    expect(mayHaveNoData(BCN.z, BCN.y)).toBe(false);
    expect(mayHaveNoData(DENMARK.z, DENMARK.y)).toBe(true);
  });
});

describe('createNasaTrueColorSource', () => {
  beforeEach(() => {
    satProxy.base = 'https://sat.example';
    satProxy.listeners.clear();
    satProxy.recheck.mockClear();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('és una font de tessel·les raster de 256 px fins al z8, amb el crèdit', () => {
    const source = createNasaTrueColorSource();
    expect(source).toMatchObject({ id: 'source-nasa-real', type: 'custom', dataType: 'raster', tileSize: 256, minzoom: 0, maxzoom: NASA_TRUECOLOR_MAXZOOM, attribution: '&copy; NASA / NOAA' });
  });

  it('demana la tessel·la al worker de satèl·lit, a l\'adreça triada en aquell moment', async () => {
    const { fetchMock } = stubTile(rgbaTile(() => 200));
    const source = createNasaTrueColorSource();
    const s = signal();

    await source.loadTile(BCN, { signal: s });
    satProxy.base = 'https://reserva.example';
    await source.loadTile(BCN, { signal: s });

    expect(fetchMock).toHaveBeenNthCalledWith(1, 'https://sat.example/nasa-truecolor/7/64/47.jpg?v=2', { signal: s });
    expect(fetchMock).toHaveBeenNthCalledWith(2, 'https://reserva.example/nasa-truecolor/7/64/47.jpg?v=2', { signal: s });
  });

  it('prop de l\'equador la tessel·la passa tal com arriba, sense llegir-ne els píxels', async () => {
    const { bitmap, getContext } = stubTile(rgbaTile(() => 0));

    expect(await createNasaTrueColorSource().loadTile(BCN, { signal: signal() })).toBe(bitmap);
    expect(getContext).not.toHaveBeenCalled();
  });

  it('una tessel·la negra del tot (nit polar) torna transparent, no buida', async () => {
    const { bitmap, imageData } = stubTile(rgbaTile(() => 1));

    const result = await createNasaTrueColorSource().loadTile(DENMARK, { signal: signal() });

    expect(result).toBe(imageData);
    expect(imageData.data.every((v) => v === 0)).toBe(true);
    expect(bitmap.close).toHaveBeenCalled();
  });

  it('una tessel·la amb negre a dalt i foto a sota: el negre transparent, la foto opaca', async () => {
    const { imageData, ctx, getContext } = stubTile(rgbaTile((_x, y) => (y < 4 ? 0 : 200)));

    const result = await createNasaTrueColorSource().loadTile(DENMARK, { signal: signal() });

    expect(getContext).toHaveBeenCalledWith('2d', { willReadFrequently: true });
    expect(ctx.getImageData).toHaveBeenCalledWith(0, 0, SIZE, SIZE);
    expect(result).toBe(imageData);
    expect(imageData.data[3]).toBe(0);
    expect(imageData.data[(7 * SIZE + 7) * 4 + 3]).toBe(255);
  });

  it('a prop del pol però sense negre (estiu), la tessel·la de sempre', async () => {
    const { bitmap } = stubTile(rgbaTile(() => 180));

    expect(await createNasaTrueColorSource().loadTile(DENMARK, { signal: signal() })).toBe(bitmap);
    expect(bitmap.close).not.toHaveBeenCalled();
  });

  it('sense resposta del worker (xarxa), demana una altra tria d\'adreça i falla', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));

    await expect(createNasaTrueColorSource().loadTile(BCN, { signal: signal() })).rejects.toThrow('Failed to fetch');
    expect(satProxy.recheck).toHaveBeenCalledTimes(1);
  });

  it('un error HTTP o una petició cancel·lada no fan canviar d\'adreça', async () => {
    stubTile(rgbaTile(() => 200), { ok: false, status: 503 });
    await expect(createNasaTrueColorSource().loadTile(BCN, { signal: signal() })).rejects.toThrow('HTTP 503');

    const controller = new AbortController();
    controller.abort();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new DOMException('aborted', 'AbortError'); }));
    await expect(createNasaTrueColorSource().loadTile(BCN, { signal: controller.signal })).rejects.toThrow('aborted');

    expect(satProxy.recheck).not.toHaveBeenCalled();
  });

  const fakeMap = () => {
    const onRemoveMap: (() => void)[] = [];
    return { once: vi.fn((_type: 'remove', listener: () => void) => { onRemoveMap.push(listener); }), destroy: () => onRemoveMap.forEach((l) => l()) };
  };

  it('si el worker canvia d\'adreça amb la font al mapa, torna a demanar les tessel·les; un cop treta, no', () => {
    const source = createNasaTrueColorSource();
    source.clearTiles = vi.fn();

    source.onAdd(fakeMap());
    satProxy.listeners.forEach((l) => l('https://sat.example', 'https://reserva.example'));
    expect(source.clearTiles).toHaveBeenCalledTimes(1);

    source.onRemove();
    expect(satProxy.listeners.size).toBe(0);
  });

  it('en destruir el mapa sencer (tancar el radar) també deixa d\'escoltar, i no reté el mapa', () => {
    const source = createNasaTrueColorSource();
    const map = fakeMap();

    source.onAdd(map);
    expect(map.once).toHaveBeenCalledWith('remove', expect.any(Function));
    expect(satProxy.listeners.size).toBe(1);

    map.destroy();
    expect(satProxy.listeners.size).toBe(0);
  });
});
