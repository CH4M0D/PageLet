// Types for the individual zxcvbn dictionary files we import directly
// (see zxcvbn.ts for why). The packages only ship types for their index.
declare module '@zxcvbn-ts/language-en/dist/commonWords.json.mjs' {
  const words: string[];
  export default words;
}

declare module '@zxcvbn-ts/language-en/dist/firstnames.json.mjs' {
  const names: string[];
  export default names;
}

declare module '@zxcvbn-ts/language-en/dist/translations.mjs' {
  import type { translations } from '@zxcvbn-ts/language-en';
  const value: typeof translations;
  export default value;
}
