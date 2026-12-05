/**
 * The zxcvbn estimator with a trimmed set of dictionaries. Loaded on demand
 * by password-meter.ts (on the first keystroke), so pages don't wait for it.
 *
 * Kept: the common-passwords list (the one that catches "Password123!"),
 * diceware words, common English words and first names. Left out: the large
 * surname and Wikipedia lists, which more than double the download but
 * rarely change the verdict for a password someone is choosing.
 *
 * The English files are imported one by one: importing the package index
 * would decompress, and bundle, every list.
 */
import { ZxcvbnFactory } from '@zxcvbn-ts/core';
import * as common from '@zxcvbn-ts/language-common';
import commonWords from '@zxcvbn-ts/language-en/dist/commonWords.json.mjs';
import firstnames from '@zxcvbn-ts/language-en/dist/firstnames.json.mjs';
import translations from '@zxcvbn-ts/language-en/dist/translations.mjs';

const zxcvbn = new ZxcvbnFactory({
  translations,
  graphs: common.adjacencyGraphs,
  dictionary: { ...common.dictionary, commonWords, firstnames },
});

export function check(password: string): { score: number; warning: string } {
  const result = zxcvbn.check(password);
  return { score: result.score, warning: result.feedback.warning ?? '' };
}
