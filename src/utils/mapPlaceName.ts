// src/utils/mapPlaceName.ts
// El topònim d'un punt tocat al mapa, per al botó «Previsió · Pica d'Estats» de l'etiqueta (MapProbe). Surt dels noms de
// Mapbox Streets, els mateixos de la capa «Etiquetes». Aquí hi ha la part pura: quin nom es tria i quan no se'n diu cap.
import { distanceKm } from './geoDistance';
import { getCountryNamePairs, localPlaceName, type PlaceNameProps } from './mapLabels';
import { shortCoordsText } from './placeLink';
import type { Language } from '../translations';

/** Un punt del mapa que s'obre a Ara. `name` buit: el nom el busca weatherService, com amb un enllaç sense nom. */
export interface MapPlace {
  lat: number;
  lon: number;
  name: string;
  country?: string;
}

/** Què es diu d'un punt: `label`, el que porta el botó (null: «Previsió d'aquí»), i `name`, amb què s'obre Ara. */
export interface PointPlace {
  label: string | null;
  name: string;
  country?: string;
}

/** Un nom de les rajoles: un element natural (cim, llac, glacera...) o una població o barri. */
export interface NameCandidate {
  kind: 'natural' | 'settlement';
  lng: number;
  lat: number;
  properties: PlaceNameProps & Record<string, unknown>;
}

// El nom ha de ser a tocar del dit: dins de 24 px i, a més, a pocs quilòmetres. Sense el segon límit, amb el mapa allunyat
// 24 px són desenes de quilòmetres, i un cim s'obriria amb el nom d'una ciutat de la plana.
const MAX_PX = 24;
const MAX_KM: Record<NameCandidate['kind'], number> = { natural: 1, settlement: 2.5 };

// Els mars i els oceans no diuen on és el punt; els rius i les rieres són línies, i el seu nom no és el d'un lloc.
const NATURAL_CLASSES = new Set(['landform', 'glacier', 'water', 'reservoir', 'wetland']);
const SETTLEMENT_CLASSES = new Set(['settlement', 'disputed_settlement', 'settlement_subdivision']);

const isPlaceName = ({ kind, properties }: NameCandidate): boolean => {
  // Un lloc en disputa hi és repetit per a cada «worldview» (vegeu PLACE_LABEL_FILTER).
  const { worldview } = properties;
  if (worldview !== undefined && worldview !== 'all' && worldview !== 'US') return false;
  return (kind === 'natural' ? NATURAL_CLASSES : SETTLEMENT_CLASSES).has(String(properties.class));
};

/** «Pica d'Estats / Pique d'Estats»: als cims de frontera hi ha els dos noms, i al botó només n'hi cap un. */
const firstName = (name: string): string => name.split(' / ')[0].trim();

/** El nom més proper al punt, si n'hi ha cap de prou a prop. `project`: les coordenades en píxels del mapa. */
export function pickMapPlaceName(
  candidates: readonly NameCandidate[],
  point: { lng: number; lat: number },
  project: (lng: number, lat: number) => { x: number; y: number },
  lang: Language
): PointPlace | null {
  const at = project(point.lng, point.lat);
  let best: { name: string; iso: unknown; px: number } | null = null;
  for (const candidate of candidates) {
    if (!isPlaceName(candidate)) continue;
    const name = firstName(localPlaceName(candidate.properties, lang) ?? '');
    if (!name) continue;
    if (distanceKm(point.lat, point.lng, candidate.lat, candidate.lng) > MAX_KM[candidate.kind]) continue;
    const { x, y } = project(candidate.lng, candidate.lat);
    const px = Math.hypot(x - at.x, y - at.y);
    if (px <= MAX_PX && (!best || px < best.px)) best = { name, iso: candidate.properties.iso_3166_1, px };
  }
  if (!best) return null;
  const { name, iso } = best;
  return { label: name, name, country: getCountryNamePairs(lang).find(([code]) => code === iso)?.[1] };
}

/** Al mar no hi ha topònim: Ara s'obre amb les coordenades i, on aniria el país, el nom del mar («Mar Mediterrània»). */
export const seaPointPlace = (lat: number, lon: number, sea: string): PointPlace => ({ label: null, name: shortCoordsText(lat, lon), country: sea });

/** La longitud entre −180 i 180: amb el mapa allunyat, Mapbox repeteix el món i en dona de més enllà. */
export const wrapLongitude = (lng: number): number => (Math.abs(lng) <= 180 ? lng : ((((lng + 180) % 360) + 360) % 360) - 180);
