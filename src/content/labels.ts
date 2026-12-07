/**
 * The words the renderer writes into pages ("Tip", "Warning"…), in the
 * site's language. Pages are rendered when published, so changing the
 * language later affects pages as they are republished.
 */
import { createTranslator, type Locale } from '../i18n/index.js';
import type { RenderLabels } from './types.js';
import { VIDEO_PROVIDERS } from './video.js';

export function renderLabels(locale: Locale): RenderLabels {
  const t = createTranslator(locale);
  return {
    anchor: t('content.anchor'),
    callout: {
      info: t('content.callout.info'),
      tip: t('content.callout.tip'),
      warning: t('content.callout.warning'),
      danger: t('content.callout.danger'),
    },
    video: {
      play: t('content.video.play'),
      notice: {
        youtube: t('content.video.notice', { provider: VIDEO_PROVIDERS.youtube }),
        vimeo: t('content.video.notice', { provider: VIDEO_PROVIDERS.vimeo }),
      },
    },
  };
}
