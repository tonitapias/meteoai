import { describe, it, expect } from 'vitest';

// Test de contracte per a les 7 fonts d'alertes oficials. A diferència
// d'api-contract.test.ts (que prova el worker), aquí provem les APIs
// OFICIALS directament: el worker respon sempre 200+[] encara que la font
// estigui trencada (disseny "fail-open" per no petar l'app a l'usuari), així
// que provar només el worker no detectaria mai un trencament real.

// El projecte és 100% navegador (sense @types/node); aquest test corre sota
// Node/Vitest i necessita llegir les claus d'entorn, així que declarem
// l'ambient mínim en lloc d'afegir tipus globals de Node a tot el projecte.
declare const process: { env: Record<string, string | undefined> };

const TIMEOUT_MS = 15000;

describe('NWS (EUA) Contract Check', () => {
    it('hauria de respondre amb l\'estructura GeoJSON esperada', async () => {
        const response = await fetch('https://api.weather.gov/alerts/active?point=35.2,-97.4');
        expect(response.ok, `NWS ha fallat amb status: ${response.status}`).toBe(true);

        const data = await response.json();
        expect(data).toHaveProperty('features');
        expect(Array.isArray(data.features)).toBe(true);
    }, TIMEOUT_MS);
});

describe('Météo-France (mirall Opendatasoft) Contract Check', () => {
    it('hauria de respondre amb l\'estructura de registres esperada', async () => {
        const response = await fetch('https://public.opendatasoft.com/api/records/1.0/search/?dataset=weatherref-france-vigilance-meteo-departement&rows=1');
        expect(response.ok, `Météo-France (Opendatasoft) ha fallat amb status: ${response.status}`).toBe(true);

        const data = await response.json();
        expect(Array.isArray(data.records)).toBe(true);
        expect(data.records.length).toBeGreaterThan(0);
        expect(data.records[0].fields).toHaveProperty('domain_id');
        expect(data.records[0].fields).toHaveProperty('color');
    }, TIMEOUT_MS);
});

describe('IPMA (Portugal) Contract Check', () => {
    it('hauria de donar la llista de localitats amb coordenades', async () => {
        const response = await fetch('https://api.ipma.pt/open-data/distrits-islands.json');
        expect(response.ok, `IPMA (localitats) ha fallat amb status: ${response.status}`).toBe(true);

        const data = await response.json();
        expect(Array.isArray(data.data)).toBe(true);
        expect(data.data.length).toBeGreaterThan(0);
        expect(data.data[0]).toHaveProperty('idAreaAviso');
        expect(data.data[0]).toHaveProperty('latitude');
    }, TIMEOUT_MS);

    it('hauria de donar la llista d\'avisos amb l\'estructura esperada', async () => {
        const response = await fetch('https://api.ipma.pt/open-data/forecast/warnings/warnings_www.json');
        expect(response.ok, `IPMA (avisos) ha fallat amb status: ${response.status}`).toBe(true);

        const data = await response.json();
        expect(Array.isArray(data)).toBe(true);
        if (data.length > 0) {
            expect(data[0]).toHaveProperty('awarenessLevelID');
            expect(data[0]).toHaveProperty('idAreaAviso');
        }
    }, TIMEOUT_MS);
});

describe('DWD (Alemanya) Contract Check', () => {
    it('hauria de donar els avisos del WFS (GeoServer de DWD) amb els camps del CAP', async () => {
        const response = await fetch('https://maps.dwd.de/geoserver/dwd/ows?service=WFS&version=2.0.0&request=GetFeature&typeName=dwd:Warnungen_Landkreise&outputFormat=application/json&propertyName=GC_WARNCELLID,EVENT,SEVERITY,URGENCY,EXPIRES,HEADLINE,DESCRIPTION,INSTRUCTION');
        expect(response.ok, `DWD (avisos) ha fallat amb status: ${response.status}`).toBe(true);
        // Un captcha o un ExceptionReport de GeoServer també poden tornar 200.
        expect(response.headers.get('content-type') || '').toContain('json');

        const data = await response.json();
        expect(Array.isArray(data.features)).toBe(true);
        // Sense avisos vigents la llista ve buida: llavors només es pot
        // comprovar l'estructura de la resposta.
        if (data.features.length > 0) {
            expect(data.features[0].properties).toHaveProperty('GC_WARNCELLID');
            expect(data.features[0].properties).toHaveProperty('SEVERITY');
        }
    }, TIMEOUT_MS);

    it('hauria d\'ubicar un punt a la seva zona d\'avís (Offenburg -> Ortenaukreis)', async () => {
        const response = await fetch('https://maps.dwd.de/geoserver/dwd/ows?service=WFS&version=2.0.0&request=GetFeature&typeName=dwd:Warngebiete_Kreise&outputFormat=application/json&propertyName=WARNCELLID&CQL_FILTER=' + encodeURIComponent('INTERSECTS(SHAPE,POINT(48.470 7.940))'));
        expect(response.ok, `DWD (zona d'avís per punt) ha fallat amb status: ${response.status}`).toBe(true);
        expect(response.headers.get('content-type') || '').toContain('json');

        const data = await response.json();
        expect(Array.isArray(data.features)).toBe(true);
        expect(String(data.features[0]?.properties?.WARNCELLID)).toBe('108317000');
    }, TIMEOUT_MS);
});

// Fonts de reserva del worker: si es trenquen no es nota fins al dia que la principal falla.
describe('Bright Sky (reserva de DWD) Contract Check', () => {
    it("hauria de donar els avisos d'un punt amb els camps del CAP", async () => {
        const response = await fetch('https://api.brightsky.dev/alerts?lat=48.470&lon=7.940');
        expect(response.ok, `Bright Sky ha fallat amb status: ${response.status}`).toBe(true);

        const data = await response.json();
        expect(Array.isArray(data.alerts)).toBe(true);
        expect(data.location).toHaveProperty('warn_cell_id');
        for (const alert of data.alerts) {
            expect(['minor', 'moderate', 'severe', 'extreme']).toContain(alert.severity);
            expect(alert).toHaveProperty('headline_de');
            expect(alert).toHaveProperty('expires');
        }
    }, TIMEOUT_MS);

    it("fora d'Alemanya hauria de dir que no hi ha cobertura (Estrasburg)", async () => {
        const response = await fetch('https://api.brightsky.dev/alerts?lat=48.580&lon=7.750');
        expect(response.status).toBe(404);
        expect((await response.json()).detail).toMatch(/not covered/i);
    }, TIMEOUT_MS);
});

describe("Web d'AEMET (reserva d'OpenData) Contract Check", () => {
    it("hauria d'enllaçar al canal RSS un fitxer d'avisos de fa menys de 24 h", async () => {
        const response = await fetch('https://www.aemet.es/documentos_d/eltiempo/prediccion/avisos/rss/CAP_AFAE_RSS.xml');
        expect(response.ok, `El canal RSS d'AEMET ha fallat amb status: ${response.status}`).toBe(true);

        const [url, ...stamp] = (await response.text())
            .match(/https:\/\/www\.aemet\.es\/[^\s<"]*\/Z_CAP_C_LEMM_(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})_AFAE\.tar\.gz/) ?? [];
        expect(url, "El canal RSS no enllaça cap fitxer d'avisos").toBeTruthy();
        const [year, month, day, hour, minute, second] = stamp.map(Number);
        expect(Date.now() - Date.UTC(year, month - 1, day, hour, minute, second)).toBeLessThan(24 * 3600 * 1000);

        const archive = await fetch(url as string);
        expect(archive.ok, `El fitxer d'avisos del web d'AEMET ha fallat amb status: ${archive.status}`).toBe(true);
        expect(Array.from(new Uint8Array(await archive.arrayBuffer()).subarray(0, 2))).toEqual([0x1f, 0x8b]);
    }, TIMEOUT_MS);
});

describe('Protezione Civile (Itàlia) Contract Check', () => {
    it('hauria de trobar el butlletí més recent i el seu TopoJSON', async () => {
        const repo = 'pcm-dpc/DPC-Bollettini-Criticita-Idrogeologica-Idraulica';
        // Sense token, l'API de GitHub dona 60 peticions/h per IP, i les IP dels
        // runners són compartides (403). api-health-check.yml passa el
        // GITHUB_TOKEN del workflow; en local, sense la variable, va sense token.
        const githubToken = process.env.GITHUB_TOKEN;
        const githubHeaders: Record<string, string> = {
            'User-Agent': 'meteoai-health-check',
            Accept: 'application/vnd.github+json',
            ...(githubToken ? { Authorization: `Bearer ${githubToken}` } : {})
        };

        const listRes = await fetch(`https://api.github.com/repos/${repo}/commits?path=files&per_page=1`, {
            headers: githubHeaders
        });
        expect(listRes.ok, `GitHub (llista de commits) ha fallat amb status: ${listRes.status}`).toBe(true);
        const commits = await listRes.json();
        const sha = commits[0]?.sha;
        expect(sha, 'No s\'ha trobat cap commit recent a files/').toBeTruthy();

        const detailRes = await fetch(`https://api.github.com/repos/${repo}/commits/${sha}`, {
            headers: githubHeaders
        });
        expect(detailRes.ok, `GitHub (detall del commit) ha fallat amb status: ${detailRes.status}`).toBe(true);
        const detail = await detailRes.json();
        const dateTimeToken = (detail.files || [])
            .map((f: { filename?: string }) => (f.filename || '').match(/(\d{8}_\d{4})/)?.[1])
            .find((t: string | undefined) => !!t);
        expect(dateTimeToken, 'No s\'ha pogut extreure el token de data/hora del darrer commit').toBeTruthy();

        const topoRes = await fetch(`https://raw.githubusercontent.com/${repo}/master/files/topojson/${dateTimeToken}_today.json`);
        expect(topoRes.ok, `Itàlia (TopoJSON d'avui) ha fallat amb status: ${topoRes.status}`).toBe(true);

        const topo = await topoRes.json();
        expect(topo).toHaveProperty('objects');
        expect(Object.keys(topo.objects).length).toBeGreaterThan(0);
    }, TIMEOUT_MS);
});

describe('AEMET (Espanya) Contract Check', () => {
    const apiKey = process.env.AEMET_API_KEY;

    it.skipIf(!apiKey)('hauria de respondre amb l\'embolcall JSON esperat', async () => {
        const response = await fetch('https://opendata.aemet.es/opendata/api/avisos_cap/ultimoelaborado/area/esp', {
            headers: { api_key: apiKey as string }
        });
        expect(response.ok, `AEMET ha fallat amb status: ${response.status}`).toBe(true);

        const data = await response.json();
        expect(data.estado, `AEMET ha respost amb un estat inesperat: ${JSON.stringify(data)}`).toBe(200);
        expect(data).toHaveProperty('datos');
    }, TIMEOUT_MS);
});

describe('Meteocat (Catalunya) Contract Check', () => {
    const apiKey = process.env.METEOCAT_API_KEY;

    it.skipIf(!apiKey)('hauria de donar la llista de municipis amb l\'estructura esperada', async () => {
        const response = await fetch('https://api.meteo.cat/referencia/v1/municipis', {
            headers: { 'x-api-key': apiKey as string }
        });
        expect(response.ok, `Meteocat ha fallat amb status: ${response.status}`).toBe(true);

        const data = await response.json();
        expect(Array.isArray(data)).toBe(true);
        expect(data.length).toBeGreaterThan(0);
        expect(data[0]).toHaveProperty('comarca');
        expect(data[0]).toHaveProperty('coordenades');
    }, TIMEOUT_MS);
});
