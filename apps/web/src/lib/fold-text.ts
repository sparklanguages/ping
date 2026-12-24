/** Lower case, without accents, so that typing "ramon" finds Ramón. */
export const foldText = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
