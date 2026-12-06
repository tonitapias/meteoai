// src/constants/regionalModels.ts
// Registre de models mesoescalars d'alta resolució, generalitzant l'antic
// bounding-box únic d'AROME (isAromeSupported) a una llista ordenada per
// prioritat. Cada bbox és aproximat a partir de la documentació del
// proveïdor (Open-Meteo no exposa cap polígon oficial exacte) — els IDs de
// model (`apiModelId`) sí que estan verificats en viu contra l'API real
// (vegeu la conversa que va originar aquest fitxer).

export interface RegionalModelBBox {
    minLat: number;
    maxLat: number;
    minLon: number;
    maxLon: number;
}

export interface RegionalModel {
    id: 'UKMO' | 'METEOSWISS' | 'KNMI' | 'ITALIA' | 'CHMI' | 'GEOSPHERE_AT' | 'METNO' | 'DMI' | 'AROME_HD' | 'ICON_D2' | 'ALADIN_CE' | 'HRDPS' | 'HRRR' | 'JMA';
    apiModelId: string;
    label: string;
    resolutionKm: number;
    // Un array permet cobrir formes no rectangulars amb diverses caixes
    // (necessari per a HRDPS: vegeu la nota sobre el corredor dels Grans Llacs).
    bbox: RegionalModelBBox | RegionalModelBBox[];
}

const pointInBBox = (lat: number, lon: number, b: RegionalModelBBox): boolean =>
    lat >= b.minLat && lat <= b.maxLat && lon >= b.minLon && lon <= b.maxLon;

const pointInModelBBox = (lat: number, lon: number, m: RegionalModel): boolean =>
    Array.isArray(m.bbox) ? m.bbox.some(b => pointInBBox(lat, lon, b)) : pointInBBox(lat, lon, m.bbox);

// ORDRE DE PRIORITAT: el primer bbox que conté el punt guanya. Això resol
// els solapaments a les vores sense ambigüitat. Diversos models nacionals
// compactes cauen NUMÈRICAMENT dins dels rectangles amplis d'AROME_HD i
// ICON_D2 (Suïssa, Països Baixos/Bèlgica, sud d'Anglaterra, nord d'Itàlia),
// així que es comproven ABANS perquè guanyin a la seva pròpia zona:
// - UKMO abans d'AROME_HD: el sud d'Anglaterra (p.ex. Dover, ~51°N 1.3°E) cau
//   dins del bbox d'AROME_HD.
// - MeteoSwiss i KNMI abans d'AROME_HD i ICON_D2: Suïssa i els Països
//   Baixos/Bèlgica cauen dins de tots dos.
// - ItaliaMeteo abans d'ICON_D2 (nord d'Itàlia) i abans d'AROME_HD (Alps
//   occidentals italians toquen el seu bbox).
// - CHMI i GeoSphere Àustria abans d'ICON_D2: Txèquia i Àustria cauen
//   senceres dins del seu bbox. Entre elles, CHMI es comprova primer perquè
//   el seu domini real és estrictament Txèquia (fora d'aquesta zona l'API
//   torna una resposta degenerada sense camp `hourly`, capturada pel mateix
//   "mode paracaigudes" que ja gestiona qualsevol fallada de model regional),
//   mentre que el model de GeoSphere arriba molt més enllà d'Àustria (vegeu
//   la nota de la seva entrada) — posar-lo primer robaria la franja
//   fronterera txeca-austríaca a CHMI.
// - MetNo abans d'ICON_D2: el sud de Dinamarca (~54,5-55°N) toca el límit
//   superior del bbox d'ICON_D2.
// - DMI és el més ampli d'aquest grup nòrdic (domini "Centreeuropa i Nòrdics
//   fins a Islàndia"): es comprova després de MetNo perquè Islàndia és el
//   seu valor diferencial real (MetNo no la cobreix) — mateix patró que el
//   bbox ampli d'HRDPS després del corredor específic, vegeu sota.
// - ICON_D2 se solapa amb AROME_HD a l'oest (Alsàcia/Benelux) -> es queda amb AROME_HD.
// - ALADIN_CE (CHMI ALADIN Central Europe, consorci LACE) es comprova DESPRÉS
//   de tots els models nacionals europeus anteriors: el seu bbox és
//   deliberadament ampli (Polònia, Hongria, Eslovàquia, Romania, Bulgària,
//   Bàltics, Moldàvia, oest d'Ucraïna) i se solapa amb els dominis ja
//   verificats de CHMI/GeoSphere AT/ICON_D2/DMI a les vores — perquè aquests
//   guanyin sempre a la seva zona ja coberta i ALADIN_CE només ompli el buit
//   real (abans, tot aquest territori queia directament al consens global).
//   Domini real no rectangular (LACE és un consorci de serveis meteorològics,
//   no un únic país): el bbox és una aproximació generosa i intencionadament
//   conservadora als extrems (verificat en viu ciutat a ciutat — Grècia,
//   Turquia, Rússia i la resta d'Escandinàvia en queden fora expressament).
// - HRDPS es comprova ABANS que HRRR perquè la frontera EUA-Canadà NO és una
//   línia de latitud: als Grans Llacs baixa fins a ~43°N (Toronto), molt per
//   sota de ciutats nord-americanes com Minneapolis (45°N) o Seattle
//   (47.6°N). Amb un únic rectangle per model, prioritzar HRRR etiquetava
//   Toronto com a "HRRR" (model dels EUA) — per això HRDPS té un segon bbox
//   només per al corredor Grans Llacs/Sant Llorenç i es comprova primer.
//   Detroit/Windsor (ciutats bessones, una a cada país, pràcticament a les
//   mateixes coordenades) són irresolubles amb rectangles: es queden com a
//   HRDPS, una imprecisió coneguda i acceptada.
// - JMA no se solapa amb res (primer model no-europeu/nord-americà) —
//   posició irrellevant, es deixa al final per claredat.
export const REGIONAL_MODELS: RegionalModel[] = [
    {
        id: 'UKMO',
        apiModelId: 'ukmo_uk_deterministic_2km',
        label: 'UKMO',
        resolutionKm: 2.0,
        bbox: { minLat: 49.8, maxLat: 61.0, minLon: -11.0, maxLon: 2.0 }
    },
    {
        id: 'METEOSWISS',
        apiModelId: 'meteoswiss_icon_ch2',
        label: 'MeteoSwiss',
        resolutionKm: 2.0,
        bbox: { minLat: 45.5, maxLat: 48.0, minLon: 5.5, maxLon: 10.8 }
    },
    {
        id: 'KNMI',
        apiModelId: 'knmi_harmonie_arome_netherlands',
        label: 'KNMI',
        resolutionKm: 2.0,
        bbox: { minLat: 49.4, maxLat: 53.6, minLon: 2.5, maxLon: 7.3 }
    },
    {
        id: 'ITALIA',
        apiModelId: 'italia_meteo_arpae_icon_2i',
        label: 'ItaliaMeteo',
        resolutionKm: 2.0,
        bbox: { minLat: 36.0, maxLat: 47.2, minLon: 6.5, maxLon: 18.6 }
    },
    {
        id: 'CHMI',
        apiModelId: 'chmi_aladin_cz_1km',
        label: 'CHMI',
        resolutionKm: 1.0,
        bbox: { minLat: 48.5, maxLat: 51.1, minLon: 12.0, maxLon: 18.9 }
    },
    {
        // C-LAEF AlpeAdria (passada de control), d'1 km. Substitueix AROME Austria (`geosphere_arome_austria`, 2,5 km),
        // que GeoSphere va retirar el 04-11-2026: Open-Meteo el continuava servint amb totes les hores buides, sense
        // cap error, i Àustria va anar un mes amb els models globals (l'avís ara és src/test/regional-models-api-contract).
        // El seu domini és molt més ampli que el rectangle (verificat el 06-12-2026: de Frankfurt i Estrasburg a
        // Belgrad i de Praga a Florència; no Roma, Berlín, Lió ni Varsòvia), però aquí només en fa Àustria, com feia
        // AROME Austria: als altres llocs ja hi ha models nacionals i fer 1 km no vol dir que sigui millor. No el
        // canviïs per `geosphere_seamless`: després de 2,5 dies continua amb l'ECMWF fins a 15 dies (i també fora del
        // domini), i l'injector escriuria aquests dies a sobre de la previsió global.
        id: 'GEOSPHERE_AT',
        apiModelId: 'geosphere_claef_austria',
        label: 'GeoSphere AT',
        resolutionKm: 1.0,
        bbox: { minLat: 46.3, maxLat: 49.1, minLon: 9.4, maxLon: 17.3 }
    },
    {
        id: 'METNO',
        apiModelId: 'metno_nordic',
        label: 'MET Norway',
        resolutionKm: 1.0,
        bbox: { minLat: 54.5, maxLat: 71.5, minLon: 4.0, maxLon: 31.5 }
    },
    {
        id: 'DMI',
        apiModelId: 'dmi_harmonie_arome_europe',
        label: 'DMI',
        resolutionKm: 2.0,
        bbox: { minLat: 54.0, maxLat: 67.0, minLon: -25.0, maxLon: 31.0 }
    },
    {
        // La vora oest del domini real és en diagonal (de -8,25° a 38° N fins a -9,34° a 44° N) i la sud, a ~37,8° N.
        // Per aquestes vores entren els fronts atlàntics, i AROME necessita uns 70-100 km per formar-ne la pluja: a
        // prop seu en fa molt menys de la real. Per això la cantonada sud-oest (Alentejo i sud de la Beira Baixa)
        // en queda fora i hi va el model global. Verificat el 07-12-2026 amb els pluviòmetres oficials (AEMET, IPMA)
        // d'un any: a Beja AROME troba 25 dels 78 dies de pluja (el global, 57), en fa el 45 % de la real i hi
        // erra més la temperatura (+0,5 °C); a Badajoz, Càceres i Ourense és igual o millor que el global. Per on
        // passa el tall, un mapa d'AROME contra el global: a l'oest de -7° i al sud de 40° N perd entre un quart i
        // tres quarts dels dies de pluja. No l'eixamplis a Galícia ni a Portugal pel mateix motiu (Porto, Vigo).
        id: 'AROME_HD',
        apiModelId: 'meteofrance_arome_france_hd',
        label: 'AROME HD',
        resolutionKm: 1.5,
        bbox: [
            { minLat: 40.0, maxLat: 53.0, minLon: -8.0, maxLon: 12.0 },
            // Al sud de 40° N, només a l'est de -7°: Badajoz i Mérida hi són; Évora, Beja, Elvas i Portalegre, no.
            { minLat: 38.0, maxLat: 40.0, minLon: -7.0, maxLon: 12.0 }
        ]
    },
    {
        id: 'ICON_D2',
        apiModelId: 'icon_d2',
        label: 'ICON-D2',
        resolutionKm: 2.2,
        bbox: { minLat: 42.0, maxLat: 55.0, minLon: 1.0, maxLon: 19.0 }
    },
    {
        // [NOU] Polònia, Hongria, Eslovàquia, Romania, Bulgària, Bàltics i
        // Moldàvia no tenien cap model regional (queien directament al
        // consens global) — IDs i domini real verificats en viu contra
        // l'API (ciutat a ciutat) abans d'afegir-lo.
        id: 'ALADIN_CE',
        apiModelId: 'chmi_aladin_central_europe_2km',
        label: 'ALADIN-CE',
        resolutionKm: 2.0,
        bbox: { minLat: 42.0, maxLat: 58.5, minLon: 12.0, maxLon: 31.5 }
    },
    {
        id: 'HRDPS',
        apiModelId: 'gem_hrdps_continental',
        label: 'HRDPS',
        resolutionKm: 2.5,
        bbox: [
            // Canadà, clarament al nord del paral·lel 49 (Vancouver, Calgary, Winnipeg...)
            { minLat: 49.0, maxLat: 75.0, minLon: -141.0, maxLon: -52.0 },
            // Corredor Grans Llacs / Sant Llorenç (Toronto, Ottawa, Montreal)
            { minLat: 42.0, maxLat: 47.0, minLon: -84.0, maxLon: -72.0 }
        ]
    },
    {
        id: 'HRRR',
        apiModelId: 'ncep_hrrr_conus',
        label: 'HRRR',
        resolutionKm: 3.0,
        bbox: { minLat: 21.0, maxLat: 49.0, minLon: -125.0, maxLon: -66.0 }
    },
    {
        id: 'JMA',
        apiModelId: 'jma_msm',
        label: 'JMA',
        resolutionKm: 5.0,
        bbox: { minLat: 24.0, maxLat: 46.0, minLon: 122.0, maxLon: 146.0 }
    }
];

/**
 * Tria el model regional d'alta resolució per a unes coordenades, o `null`
 * si cap el cobreix (fallback al blend global — ECMWF IFS, ja inclòs a
 * API_MODELS_LIST sense cap crida addicional).
 */
export const selectRegionalModel = (
    lat: number | null | undefined,
    lon: number | null | undefined
): RegionalModel | null => {
    if (typeof lat !== 'number' || typeof lon !== 'number' || isNaN(lat) || isNaN(lon)) return null;

    return REGIONAL_MODELS.find(m => pointInModelBBox(lat, lon, m)) ?? null;
};

const REGIONAL_MODEL_LABELS = new Set(REGIONAL_MODELS.map(m => m.label));

/**
 * `current.source` només es marca amb l'etiqueta d'un model regional quan
 * `injectHighResModels` ha sobreescrit de debò com a mínim un camp real
 * (vegeu regionalModelEngine.ts) — mai per a dades del blend global. Per tant,
 * comprovar pertinença a aquest conjunt equival a "hi ha un model regional
 * actiu", sense dependre d'una etiqueta fixa com abans ('AROME HD').
 */
export const isRegionalModelActive = (source: string | null | undefined): boolean =>
    typeof source === 'string' && REGIONAL_MODEL_LABELS.has(source);

/**
 * Clau sintètica de `hourly` (1 = sí, null = no) que marca les hores la temperatura de les quals ve
 * d'un model regional (vegeu regionalModelEngine.injectHourly). Les màximes i mínimes de la previsió
 * setmanal surten de les hores, així que és la manera de saber de quin model ve cada dia.
 */
export const REGIONAL_TEMP_FLAG_KEY = 'regional_temperature_2m';

/**
 * Com REGIONAL_TEMP_FLAG_KEY, per a la isoterma 0 °C: molts models regionals no la publiquen (AROME HD, ALADIN-CE,
 * HRDPS...) i a la sèrie combinada hi queda la del model global. Sense aquesta marca, la cota de neu sortia amb el nom
 * del model regional (Kíev, 30-11-2026: "ALADIN-CE" amb la isoterma d'ICON).
 */
export const REGIONAL_FREEZING_FLAG_KEY = 'regional_freezing_level_height';

/**
 * Regex compartida per netejar els sufixos de model que Open-Meteo afegeix
 * a les claus quan es demanen múltiples `models=` (p.ex. `temperature_2m_icon_d2`).
 * Es genera a partir del registre perquè regionalModelEngine.ts i useRegionalModel.ts
 * no mantinguin cadascun la seva pròpia llista hardcodejada.
 */
export const buildModelSuffixRegex = (): RegExp => {
    const suffixes = REGIONAL_MODELS.map(m => `_${m.apiModelId}`);
    suffixes.push('_best_match', '_ecmwf', '_gfs', '_icon');
    return new RegExp(suffixes.join('|'), 'g');
};
