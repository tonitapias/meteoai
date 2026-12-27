// src/utils/seaName.ts
// El nom del mar o de l'oceà d'un punt, de la resposta de la geocodificació inversa (BigDataCloud). A alta mar no hi ha
// ni poble ni país, i la «localitat» sol ser la zona econòmica («Exclusive economic zone of Spain») o un continent
// («Àfrica», al sud de les Canàries): el mar és en una altra llista de la mateixa resposta.

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

// Paraula sencera (\b no serveix: "oceà" acaba en lletra no ASCII).
const SEA_WORDS = /(^|[^\p{L}])(ocean|sea|oceà|mar|océano|océan|mer)([^\p{L}]|$)/iu;

/** «mar Mediterrània»; null si la resposta no en diu cap. La descripció hi compta: en castellà el nom és «Mediterráneo». */
export function seaNameOf(json: unknown): string | null {
  const data = json as {
    city?: unknown; locality?: unknown; countryName?: unknown;
    localityInfo?: { informative?: { name?: unknown; description?: unknown }[] };
  } | null;
  const entry = data?.localityInfo?.informative?.find((i) => SEA_WORDS.test(`${text(i.description) ?? ''} ${text(i.name) ?? ''}`));
  if (text(entry?.name)) return text(entry?.name);
  // Sense país, el que el servei anomena localitat pot ser l'aigua on cau el punt.
  const locality = text(data?.city) ?? text(data?.locality);
  return !text(data?.countryName) && locality && SEA_WORDS.test(locality) ? locality : null;
}
