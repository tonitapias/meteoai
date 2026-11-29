// src/utils/tileSourceRetarget.ts
// Canvia l'adreça de les fonts de tessel·les del mapa ja creades (vegeu services/satProxyBase.ts): quan el worker de
// satèl·lit passa a l'adreça de reserva, o en torna. setTiles() recarrega la font, i les tessel·les que havien fallat
// es tornen a demanar. Només s'executa quan la tria canvia (com a molt un cop cada pocs minuts), mai mentre es mou el
// mapa.

/** El que en fa servir del mapa de Mapbox (així es pot provar sense WebGL). */
export interface RetargetableMap {
  getStyle: () => { sources?: Record<string, unknown> } | null | undefined;
  getSource: (id: string) => unknown;
}

interface TileSourceLike {
  tiles?: unknown;
  setTiles?: (tiles: string[]) => unknown;
}

const withBase = (url: string, base: string) => url.startsWith(`${base}/`);

/** La font fa servir l'adreça `base` (només les de tessel·les amb `tiles`). */
export const tileSourceUsesBase = (map: RetargetableMap, sourceId: string, base: string): boolean => {
  const tiles = (map.getSource(sourceId) as TileSourceLike | undefined)?.tiles;
  return Array.isArray(tiles) && tiles.some((t) => typeof t === 'string' && withBase(t, base));
};

/** Passa de `from` a `to` les fonts que en fan servir; torna els identificadors canviats. */
export const retargetTileSources = (map: RetargetableMap, from: string, to: string): string[] => {
  let ids: string[];
  try {
    ids = Object.keys(map.getStyle()?.sources ?? {});
  } catch {
    return []; // Mapa destruït o sense estil: les fonts noves ja naixeran amb l'adreça bona.
  }
  const changed: string[] = [];
  for (const id of ids) {
    const source = map.getSource(id) as TileSourceLike | undefined;
    const tiles = source?.tiles;
    if (!source || typeof source.setTiles !== 'function' || !Array.isArray(tiles)) continue;
    if (!tiles.some((t) => typeof t === 'string' && withBase(t, from))) continue;
    try {
      source.setTiles(tiles.map((t: string) => (withBase(t, from) ? to + t.slice(from.length) : t)));
      changed.push(id);
    } catch (error) {
      console.warn(`[Zero Risk] No s'ha pogut canviar l'adreça de ${id}:`, error);
    }
  }
  return changed;
};
