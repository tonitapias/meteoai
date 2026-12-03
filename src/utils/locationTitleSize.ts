// src/utils/locationTitleSize.ts
/**
 * Mida del nom del lloc (el h1 de la targeta d'Ara) segons la seva paraula més llarga: una paraula no es pot partir bé, i
 * amb `break-words` el navegador la tallava per on podia ("BARCELO / NA" a la tauleta, on el nom tenia 60 px de lletra en
 * una columna de 271; "CASTELLDEF / ELS" al mòbil).
 * Cada graó cap a l'amplada més estreta de cada tram, mesurada: 254 px a 320, 271 a la tauleta (768), 527 a 1024 i 367 a
 * 1280 (la targeta passa a 2/3). La lletra negra en majúscules fa fins a ~0,68 em per caràcter. Els noms curts
 * (Girona, Reus, Lleida...) conserven la mida gran de sempre a la tauleta.
 */
export const locationTitleSize = (name: string): string => {
  const longest = name.split(/[\s\-–]+/).reduce((max, word) => Math.max(max, [...word].length), 0);
  if (longest <= 6) return 'text-4xl md:text-6xl';
  if (longest <= 8) return 'text-4xl md:text-5xl lg:text-6xl';
  if (longest <= 9) return 'text-4xl lg:text-6xl xl:text-[3.5rem]';
  if (longest <= 11) return 'text-[2rem] sm:text-4xl lg:text-6xl xl:text-5xl';
  if (longest <= 13) return 'text-[1.75rem] sm:text-[2rem] lg:text-5xl xl:text-4xl';
  return 'text-2xl sm:text-[1.75rem] lg:text-4xl xl:text-[2rem]';
};
