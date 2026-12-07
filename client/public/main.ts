/**
 * Reader-side enhancements for the public site. Everything here is optional:
 * without JavaScript the site still reads, searches (the /search page) and
 * navigates (the tree sits above the content on phones).
 */
import { initCopy } from './copy.js';
import { initDrawer } from './drawer.js';
import { readLabels } from './labels.js';
import { initSearch } from './search.js';
import { initTheme } from './theme.js';
import { initToc } from './toc.js';
import { initVideos } from './video.js';

const labels = readLabels();
initSearch(labels);
initTheme(labels);
initDrawer();
initCopy(labels);
initToc();
initVideos();
