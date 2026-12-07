/**
 * The text of each email, in the site's language. Plain text only: it reads
 * the same in every mail app and can't hide where a link goes.
 */
import type { Translate } from '../../i18n/index.js';
import type { Role } from '../../shared/types.js';

export interface EmailMessage {
  subject: string;
  text: string;
}

const join = (...paragraphs: string[]): string => `${paragraphs.join('\n\n')}\n`;

export function inviteEmail(
  t: Translate,
  args: { site: string; inviter: string; role: Role; link: string; days: number },
): EmailMessage {
  return {
    subject: t('email.invite.subject', { site: args.site }),
    text: join(
      t('email.invite.intro', {
        inviter: args.inviter,
        site: args.site,
        role: t(`users.roles.${args.role}`),
      }),
      t('email.invite.action'),
      args.link,
      t('email.invite.expiry', { count: args.days }),
      t('email.ignore'),
    ),
  };
}

export function resetEmail(
  t: Translate,
  args: { site: string; link: string; hours: number },
): EmailMessage {
  return {
    subject: t('email.reset.subject', { site: args.site }),
    text: join(
      t('email.reset.intro', { site: args.site }),
      args.link,
      t('email.reset.expiry', { count: args.hours }),
      t('email.reset.ignore'),
    ),
  };
}

export function testEmail(t: Translate, args: { site: string; name: string }): EmailMessage {
  return {
    subject: t('email.test.subject', { site: args.site }),
    text: join(t('email.test.body', { name: args.name, site: args.site })),
  };
}
