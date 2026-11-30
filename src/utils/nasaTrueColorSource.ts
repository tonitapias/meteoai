// src/utils/nasaTrueColorSource.ts
// La font de Mapbox de la Foto NASA del radar (layer-nasa-real): les tessel·les del worker de satèl·lit
// (/nasa-truecolor, que tria la data de cada tessel·la, vegeu useMapLifecycle.ts) sense el negre on el satèl·lit no hi
// va veure res, que es torna transparent perquè s'hi vegi el mapa de fons (vegeu nasaNoData.ts). Una font "raster"
// pinta el JPEG tal com arriba; aquesta és "custom": baixa la tessel·la, la descodifica i en retoca els píxels abans de
// donar-la a Mapbox.
//
// Fil principal (INP): només es llegeixen els píxels de les tessel·les que arriben més enllà de ±NO_DATA_MIN_LAT, on hi
// pot haver foscor. La resta passa tal com arriba, com abans, descodificada fora del fil amb createImageBitmap.
import { clearNoData } from './nasaNoData';
import { onSatProxyBaseChange, recheckSatProxy, satProxyBase } from '../services/satProxyBase';

export const NASA_TRUECOLOR_SOURCE_ID = 'source-nasa-real';
/** El detall màxim que serveix el worker (més enllà, Mapbox amplia la del z8). */
export const NASA_TRUECOLOR_MAXZOOM = 8;
/**
 * La foscor de l'hora de pas (13:30 solars) no arriba tan a prop de l'equador: el 29-11-2026 arribava a 56° N, i al
 * solstici, calculat amb les vores de les passades (fins a 1,5 h abans o després del migdia de la passada), uns 50°.
 */
export const NO_DATA_MIN_LAT = 45;

/** `?v=2`: el worker l'ignora; només fa que el navegador no reaprofiti les tessel·les negres d'abans del 13-10-2026. */
export const nasaTrueColorTileUrl = (base: string, z: number, x: number, y: number): string =>
  `${base}/nasa-truecolor/${z}/${x}/${y}.jpg?v=2`;

/** Latitud de la vora de dalt de la fila `y` de tessel·les (Web Mercator). */
const rowTopLat = (y: number, z: number): number => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;

/** La fila `y` de tessel·les arriba més enllà de ±NO_DATA_MIN_LAT, on hi pot haver negre sense dades. */
export const mayHaveNoData = (z: number, y: number): boolean =>
  rowTopLat(y, z) > NO_DATA_MIN_LAT || rowTopLat(y + 1, z) < -NO_DATA_MIN_LAT;

type TileImage = ImageBitmap | HTMLImageElement | ImageData;
type TileId = { z: number; x: number; y: number };
/** El que en fa servir del mapa: saber quan es destrueix. */
type MapLike = { once: (type: 'remove', listener: () => void) => unknown };

/** El que Mapbox demana a una font "custom" (CustomSourceInterface, que mapbox-gl no exporta). */
export interface NasaTrueColorSource {
  id: string;
  type: 'custom';
  dataType: 'raster';
  tileSize: number;
  minzoom: number;
  maxzoom: number;
  attribution: string;
  loadTile: (tile: TileId, options: { signal: AbortSignal }) => Promise<TileImage | null | undefined>;
  onAdd: (map: MapLike) => void;
  onRemove: () => void;
  /** Mapbox l'hi posa en afegir la font: torna a demanar totes les tessel·les. */
  clearTiles?: () => void;
}

async function fetchTile({ z, x, y }: TileId, signal: AbortSignal): Promise<Blob> {
  let response: Response;
  try {
    response = await fetch(nasaTrueColorTileUrl(satProxyBase(), z, x, y), { signal });
  } catch (error) {
    // Sense resposta (no un error HTTP): potser un bloqueig ha començat amb el radar obert. Si la reserva respon, la
    // font torna a demanar les tessel·les a la nova adreça (onAdd).
    if (!signal.aborted) recheckSatProxy();
    throw error;
  }
  if (!response.ok) throw new Error(`Foto NASA: HTTP ${response.status} a ${z}/${x}/${y}`);
  return response.blob();
}

function loadImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Foto NASA: imatge il·legible'));
    };
    img.src = url;
  });
}

/** La tessel·la descodificada, sense el negre si `clean` (o tota transparent si era negra del tot). */
async function decodeTile(blob: Blob, clean: boolean): Promise<TileImage> {
  const image: ImageBitmap | HTMLImageElement = typeof createImageBitmap === 'function' ? await createImageBitmap(blob) : await loadImage(blob);
  if (!clean) return image;

  const { width, height } = image;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return image; // Sense canvas, com abans: amb el negre.
  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, width, height);
  const coverage = clearNoData(pixels.data, width, height);
  if (coverage === 'none') return image;
  if ('close' in image) image.close();
  // Tota negra: transparent. No es torna `null` (res a pintar): Mapbox hi faria servir una textura d'una tessel·la
  // descarregada sense esborrar-la, i s'hi veuria aquella altra imatge.
  if (coverage === 'all') pixels.data.fill(0);
  return pixels;
}

export function createNasaTrueColorSource(id: string = NASA_TRUECOLOR_SOURCE_ID): NasaTrueColorSource {
  let offBaseChange: (() => void) | null = null;
  const source: NasaTrueColorSource = {
    id,
    type: 'custom',
    dataType: 'raster',
    tileSize: 256,
    minzoom: 0,
    maxzoom: NASA_TRUECOLOR_MAXZOOM,
    attribution: '&copy; NASA / NOAA',
    async loadTile(tile, { signal }) {
      const blob = await fetchTile(tile, signal);
      return decodeTile(blob, mayHaveNoData(tile.z, tile.y));
    },
    onAdd(map) {
      // El worker ha canviat d'adreça (vegeu services/satProxyBase.ts): les tessel·les que havien fallat, de nou.
      offBaseChange?.();
      const off = onSatProxyBaseChange(() => source.clearTiles?.());
      offBaseChange = off;
      // Quan es destrueix el mapa sencer (es tanca el radar, o es recrea en perdre el context WebGL), Mapbox no crida
      // onRemove: sense això, l'avís quedaria viu i retindria el mapa vell a la memòria.
      map.once('remove', () => {
        off();
        if (offBaseChange === off) offBaseChange = null;
      });
    },
    onRemove() {
      offBaseChange?.();
      offBaseChange = null;
    },
  };
  return source;
}
