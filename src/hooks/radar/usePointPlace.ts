// src/hooks/radar/usePointPlace.ts
// El nom del punt tocat al mapa: el topònim del mateix mapa si n'hi ha cap a tocar i, si no, el municipi (el servei del
// botó de localitzar). Vegeu utils/mapPlaceName.ts.
import { useEffect, useState, type MutableRefObject } from 'react';
import type { Map } from 'mapbox-gl';
import { reverseMunicipality } from '../../services/geocodingService';
import type { Language } from '../../translations';
import { NATURAL_LABEL_SOURCE_LAYER, PLACE_LABEL_SOURCE, PLACE_LABEL_SOURCE_LAYER } from '../../utils/mapLabels';
import { Z_LAYERS } from '../../utils/radarPhysics';
import { pickMapPlaceName, seaPointPlace, wrapLongitude, type NameCandidate, type PointPlace } from '../../utils/mapPlaceName';

export const POINT_NAMES_LAYER = 'point-names';

// La primera mirada espera una mica: un doble toc (acostar el mapa) posa i treu el punt, i no ha de demanar res.
const FIRST_CHECK_MS = 250;
const CHECK_MS = 100;
/** Amb una xarxa lenta no s'esperen més les rajoles dels noms: es demana el municipi. */
const NAMES_WAIT_MS = 2500;
/**
 * Més lluny, els noms del mapa només són pobles, i cada rajola en pesa uns 150 KB: si no hi són ja (la capa «Etiquetes»),
 * n'hi ha prou amb el municipi. A partir d'aquí hi ha cims, llacs i barris.
 */
export const NAMES_MIN_ZOOM = 10;

/**
 * Fa que el mapa carregui els noms encara que «Etiquetes» estigui apagada: Mapbox només baixa les rajoles d'una font si
 * alguna capa visible la fa servir. Aquesta no pinta res (cap element no passa el filtre). false: no n'hi haurà.
 */
const requestNames = (map: Map): boolean => {
  try {
    if (!map.getSource(PLACE_LABEL_SOURCE)) return false;
    const labelsShown = map.getLayoutProperty(Z_LAYERS.PIS_6_UI, 'visibility') === 'visible';
    if (!labelsShown && map.getZoom() < NAMES_MIN_ZOOM) return false;
    if (!map.getLayer(POINT_NAMES_LAYER)) {
      map.addLayer({
        id: POINT_NAMES_LAYER,
        type: 'circle',
        source: PLACE_LABEL_SOURCE,
        'source-layer': PLACE_LABEL_SOURCE_LAYER,
        filter: ['==', ['literal', 1], 0],
      });
    }
    return true;
  } catch {
    return false; // el mapa encara no té l'estil o ja s'ha tret (pèrdua de context WebGL)
  }
};

const releaseNames = (map: Map): void => {
  try {
    if (map.getLayer(POINT_NAMES_LAYER)) map.removeLayer(POINT_NAMES_LAYER);
  } catch { /* el mapa ja s'ha tret */ }
};

const readNames = (map: Map): NameCandidate[] =>
  ([['natural', NATURAL_LABEL_SOURCE_LAYER], ['settlement', PLACE_LABEL_SOURCE_LAYER]] as const).flatMap(([kind, sourceLayer]) =>
    map.querySourceFeatures(PLACE_LABEL_SOURCE, { sourceLayer }).flatMap(({ geometry, properties }) =>
      (geometry.type === 'Point' && properties ? [{ kind, lng: geometry.coordinates[0], lat: geometry.coordinates[1], properties }] : [])));

/** undefined mentre es busca. */
export function usePointPlace(
  mapRef: MutableRefObject<Map | null>, webglKey: number, point: { lng: number; lat: number } | null, lang: Language
): PointPlace | undefined {
  const lng = point?.lng;
  const lat = point?.lat;
  const key = point ? `${point.lng}|${point.lat}|${lang}` : null;
  const [read, setRead] = useState<{ key: string; place: PointPlace } | null>(null);
  const found = read !== null && read.key === key;

  useEffect(() => {
    const map = mapRef.current;
    if (!map || key === null || lng === undefined || lat === undefined || found) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const finish = (place: PointPlace) => { if (!cancelled) setRead({ key, place }); };

    const hasNames = requestNames(map);
    // Fins al fotograma següent la font encara no sap que la necessiten, i diu que ja ho té tot carregat.
    let drawn = false;
    const onRender = () => { drawn = true; };
    map.once('render', onRender);

    const askMunicipality = async () => {
      const lon = wrapLongitude(lng);
      const municipality = await reverseMunicipality(lat, lon, lang);
      if (!municipality) finish({ label: null, name: '' });
      else if (municipality.atSea) finish(seaPointPlace(lat, lon, municipality.city));
      else finish({ label: municipality.city, name: municipality.city, country: municipality.country });
    };
    const startedAt = performance.now();
    const check = () => {
      let place: PointPlace | null = null;
      if (hasNames) {
        try {
          if (!(drawn && map.isSourceLoaded(PLACE_LABEL_SOURCE)) && performance.now() - startedAt < NAMES_WAIT_MS) {
            timer = setTimeout(check, CHECK_MS);
            return;
          }
          place = pickMapPlaceName(readNames(map), { lng, lat }, (x, y) => map.project([x, y]), lang);
        } catch { /* el mapa ja s'ha tret: queda el municipi */ }
        // Un cop llegits, el mapa no n'ha de baixar més en moure'l.
        releaseNames(map);
      }
      if (place) finish(place);
      else void askMunicipality();
    };
    timer = setTimeout(check, FIRST_CHECK_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      map.off('render', onRender);
      releaseNames(map);
    };
  }, [mapRef, webglKey, key, lng, lat, lang, found]);

  return found ? read.place : undefined;
}
