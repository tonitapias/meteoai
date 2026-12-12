// src/constants/apiConfig.ts

// Previsió d'Open-Meteo: la principal (services/weatherApi) i la consulta mínima de l'ascensor de la benvinguda.
export const OPEN_METEO_FORECAST_URL: string = import.meta.env.VITE_API_WEATHER_BASE || "https://api.open-meteo.com/v1/forecast";

export const API_TIMEOUT_DEFAULT = 10000;
// Peticions a api.open-meteo.com (la principal i el model regional): UN sol intent llarg. Amb el servidor lent
// (13-10-2026: 13-16 s) els 3 intents tallats als 10 s no arribaven mai a la resposta i l'app es quedava sense dades.
// El regional va al mateix servidor, que per defecte serveix d'una en una les peticions d'una mateixa IP
// (ConcurrencyGroupLimiter d'Open-Meteo): pot fer cua darrere la principal i necessita el mateix marge.
export const API_FORECAST_TIMEOUT = 25000;
// Espera abans de cada reintent quan Open-Meteo torna 5xx o la xarxa cau (un 4xx, com el 429 de quota, no es
// reintenta). Amb 1 s i 2 s, durant una sobrecàrrega (503, Sentry 14-10-2026) els tres intents queien en 3 s.
export const API_RETRY_DELAYS_MS = [3000, 8000] as const;
// La qualitat de l'aire que encara no ha arribat quan surt la previsió: el giny diu «carregant» com a molt aquesta
// estona i després «N/D». Amb el servidor de l'aire lent i tornant 503, els tres intents (9 s cadascun, amb les esperes
// de dalt) el deixaven ~38 s en «carregant». La petició continua: si arriba més tard, el giny la mostra igualment.
export const AQI_PENDING_MAX_MS = 10000;

// --- PARÀMETRES GENERALS DE LA PETICIÓ ---
export const API_FORECAST_DAYS = "8"; // Dies de previsió
// ECMWF de comparació: 'ecmwf_ifs', l'IFS de 9 km (des del 12-2026). Abans 'ecmwf_ifs025' (0,25°, uns 25 km) i, abans
// encara, 'ecmwf_ifs04' (0,4°), retirat per Open-Meteo: amb aquell, hourlyComparison.ecmwf quedava sempre buit.
// Mesurat (12-2026) contra els METAR de 18 aeroports (Catalunya, França, Portugal, Grècia, EUA, Delhi, Sydney i São
// Paulo), desembre 2025 – novembre 2026, previsió del dia abans: error de la temperatura horària 1,31 contra 1,41 °C,
// màxima 1,18 contra 1,29 i mínima 1,27 contra 1,45 (semblant als dies 3 i 5); vent 5,3 contra 5,6 km/h; pluja,
// pràcticament igual. Guanya sobretot fora d'Europa i a la costa (aeroport de Barcelona, Faro, Atenes); a França empata i
// hi fa una mica pitjor les mínimes. L'acord entre models gairebé no es mou: la insígnia de les 6 h, la fiabilitat i el
// rang probable continuen dient la veritat amb les seves xifres («±3°» conté la real el 80,6 % de les vegades, abans el
// 81,6 %; el rang del 80 %, del 78,8 al 84,4 % segons el dia). Open-Meteo el serveix hora a hora (el de 25 km, cada 3
// hores i interpolat), fins a ~349 h, i a la mateixa velocitat.
// ATENCIÓ: no porta vent a 500 hPa (el cisallament surt del GFS, vegeu rules/shearRules.ts) ni isoterma 0 °C (com el de
// 25 km). I no s'ha de demanar alhora amb 'ecmwf_ifs025': normData.ts posa tot el que porta '_ecmwf_' al mateix calaix.
// Fora d'Europa (Delhi, Sydney, São Paulo...) best_match ÉS aquest model: la línia ECMWF dels gràfics coincideix amb la
// principal i no es dibuixa dues vegades (chartInsights.modelsIdenticalToPrimary).
// 'ecmwf_aifs025_single' és el model d'IA de l'ECMWF (AIFS) — verificat en viu que
// és l'ID correcte; 'ecmwf_aifs025' (sense '_single') existeix però retorna sempre
// hores nul·les, el mateix parany silenciós que amb l'antic 'ecmwf_ifs04'.
// 'gfs_global' i no 'gfs_seamless': als EUA, el seamless és l'HRRR (el model regional de l'app) fins on arriba, i el GFS de
// la comparació era el mateix model que la línia principal (en viu el 07/12/2026, a Nova York i Denver, 44 de 47 hores
// idèntiques en temperatura, vent i ratxa; arxiu de passades anteriors de 2026, el 100 % a KJFK i KDEN). Fora del domini
// de l'HRRR tots dos són idèntics en totes les variables de l'app (Barcelona i Sevilla, 07/12/2026). 'ncep_gfs025' torna
// totes les hores nul·les; 'ncep_gfs013' és un àlies de 'gfs_global'.
// Que cap dels quatre globals no quedi buit en silenci ho vigila src/test/global-models-api-contract.test.ts (diari).
export const API_MODELS_LIST = "best_match,ecmwf_ifs,ecmwf_aifs025_single,gfs_global,icon_seamless"; // Models base

// La previsió es demana en DUES peticions (services/weatherApi.ts::getWeatherData). Open-Meteo compta cada 10 variables
// com una consulta i multiplica les variables pel nombre de models (open-meteo.com/en/pricing): les 70 variables als 5
// models comptaven 35 consultes per lloc. Amb diversos models, el temps actual només arriba d'un (verificat en viu el
// 12-12-2026), i dels 4 de comparació l'app en llençava gairebé tots els agregats diaris. Ara el model principal porta
// totes les variables (7 consultes) i els de comparació, només el que se'n fa servir (12,8): totes les horàries (gràfics,
// icones, cota de neu, cisallament, acord a curt termini i forats de la principal, vegeu weatherMappers.getSmartVal) i,
// dels dies, PARAMS_DAILY_COMPARISON. Verificat en viu (Barcelona, Nova York i Delhi): les 202 sèries que fa servir l'app
// surten idèntiques de les dues maneres. Només canvien la latitud i la longitud de la resposta (el punt de la graella del
// model), que l'app no fa servir: la ubicació és la del lloc cercat (WeatherRepository, processedData.location).
export const API_PRIMARY_MODEL = "best_match";
export const API_COMPARISON_MODELS = API_MODELS_LIST.split(',').filter(m => m !== API_PRIMARY_MODEL).join(',');

// --- CONFIGURACIÓ DE VARIABLES METEOROLÒGIQUES ---
// MILLORA DE SEGURETAT: Afegim 'as const' per fer les llistes de lectura exclusiva (Read-Only).
// Això evita mutacions accidentals (bugs) des d'altres parts de l'app.

export const PARAMS_CURRENT = [
    "temperature_2m", "relative_humidity_2m", "apparent_temperature", "is_day", 
    "precipitation", "rain", "showers", "snowfall", "weather_code", "cloud_cover", 
    "pressure_msl", "surface_pressure", "wind_speed_10m", "wind_direction_10m", 
    "wind_gusts_10m", "cloud_cover_low", "cloud_cover_mid", "cloud_cover_high", "visibility"
] as const;

export const PARAMS_HOURLY = [
    "temperature_2m", "relative_humidity_2m", "dew_point_2m", "apparent_temperature", 
    "precipitation_probability", "precipitation", "rain", "showers", "snowfall", "snow_depth", 
    "weather_code", "pressure_msl", "surface_pressure", "cloud_cover", "cloud_cover_low", 
    "cloud_cover_mid", "cloud_cover_high", "visibility", "evapotranspiration", 
    "wind_speed_10m", "wind_direction_10m", "wind_gusts_10m", "uv_index", "uv_index_clear_sky", 
    "is_day", "cape", "freezing_level_height",
    // Vent a 500 hPa: amb el de 10 m del MATEIX model, el cisallament del modal de tempesta (utils/rules/shearRules.ts)
    "wind_speed_500hPa", "wind_direction_500hPa"
] as const;

export const PARAMS_DAILY = [
    "weather_code", "temperature_2m_max", "temperature_2m_min", "apparent_temperature_max", 
    "apparent_temperature_min", "sunrise", "sunset", "daylight_duration", "sunshine_duration", 
    "uv_index_max", "uv_index_clear_sky_max", "precipitation_sum", "rain_sum", "showers_sum", 
    "snowfall_sum", "precipitation_hours", "precipitation_probability_max", "wind_speed_10m_max", 
    "wind_gusts_10m_max", "wind_direction_10m_dominant", "shortwave_radiation_sum", 
    "et0_fao_evapotranspiration"
] as const;

// Agregats diaris dels models de comparació: els que llegeixen el rang entre models i la fiabilitat de cada dia
// (utils/dailyModelSpread.ts i rules/reliabilityRules.ts). Si una pantalla nova en necessita un altre, cal afegir-lo aquí.
export const PARAMS_DAILY_COMPARISON = [
    "temperature_2m_max", "temperature_2m_min", "precipitation_sum"
] as const;

// --- QUALITAT DE L'AIRE ---

export const PARAMS_AQI_CURRENT = [
    "european_aqi", "us_aqi", "pm10", "pm2_5", "nitrogen_dioxide", "ozone",
    "sulphur_dioxide", "dust", "uv_index", "ammonia", "alder_pollen", "birch_pollen",
    "grass_pollen", "mugwort_pollen", "olive_pollen", "ragweed_pollen",
    // Subíndex europeu de cada contaminant (mateixa escala que european_aqi, que n'és el màxim): el color de les
    // barres del giny de Qualitat de l'aire (utils/aqiLevel.ts::extractPollutantBreakdown).
    "european_aqi_pm2_5", "european_aqi_pm10", "european_aqi_nitrogen_dioxide", "european_aqi_ozone"
] as const;

export const PARAMS_AQI_HOURLY = [
    "european_aqi", "pm10", "pm2_5", "nitrogen_dioxide", "ozone", "sulphur_dioxide"
] as const;

// --- MODELS REGIONALS D'ALTA RESOLUCIÓ (AROME / ICON-D2 / HRRR / HRDPS) ---
// [NETEJA] Abans nomia's AROME_CURRENT/AROME_HOURLY perquè AROME era l'únic
// model regional. La llista de camps és vàlida per als 4 (verificat en viu
// contra Open-Meteo: HRRR i ICON-D2 la suporten al 100%; HRDPS no té
// 'visibility' ni 'freezing_level_height', però el motor de merge ja ignora
// els camps null — vegeu regionalModels.ts).
// ATENCIÓ (verificat en viu): els camps que un model regional no publica queden
// a null i, un cop combinat, s'hi veu el valor del model global. AROME HD no
// porta 'weather_code', 'visibility', 'freezing_level_height' ni 'cloud_cover'
// total; d'altres (MeteoSwiss, ItaliaMeteo, GeoSphere AT, MET Norway, JMA...) no
// porten 'visibility'. Qualsevol pantalla que decideixi una icona ha de fer-ho
// sobre la sèrie combinada (utils/hourlyWeatherCode.ts), no sobre la crua.

export const REGIONAL_HD_CURRENT = [
    "temperature_2m", "relative_humidity_2m", "apparent_temperature", "is_day",
    "precipitation", "weather_code", "cloud_cover", "pressure_msl", "surface_pressure",
    "wind_speed_10m", "wind_direction_10m", "wind_gusts_10m", "cloud_cover_low",
    "cloud_cover_mid", "cloud_cover_high"
] as const;

export const REGIONAL_HD_HOURLY = [
    "temperature_2m", "relative_humidity_2m", "dew_point_2m", "apparent_temperature",
    "precipitation", "weather_code", "pressure_msl", "surface_pressure", "cloud_cover",
    "cloud_cover_low", "cloud_cover_mid", "cloud_cover_high", "visibility",
    "wind_speed_10m", "wind_direction_10m", "wind_gusts_10m", "cape",
    "freezing_level_height", "is_day"
] as const;