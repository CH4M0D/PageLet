/**
 * "Example tutorials & CTF writeups": a short Linux tutorial series, and a
 * CTF writeup that hides its hints, solution and flag in expandable blocks.
 */
import { b, c, callout, code, h, ol, p, spoiler, table, ul, type StarterSpace } from './nodes.js';

export const tutorialsStarter: StarterSpace[] = [
  {
    title: 'Tutorials',
    slug: 'tutorials',
    description: 'Step-by-step lessons, from the basics up.',
    icon: '🧭',
    pages: [
      {
        title: 'Linux basics',
        description: 'A short series on files, permissions and processes.',
        content: [
          p(
            'This series teaches the Linux commands you will use every day. Each lesson takes about ten minutes.',
          ),
          ol('File permissions', 'Processes'),
          callout(
            'tip',
            p('Follow along in a terminal: you learn more by typing the commands yourself.'),
          ),
        ],
        children: [
          {
            title: 'File permissions',
            description: 'How rwx, chmod and umask actually work.',
            content: [
              h(2, 'Reading ls -l'),
              p('Run ', c('ls -l'), ' and look at the first column:'),
              code(
                'bash',
                '$ ls -l script.sh\n-rwxr-x--- 1 sam staff 512 Dec  3 10:00 script.sh',
                'terminal',
              ),
              p(
                'After the first character come three groups of three: the ',
                b('owner'),
                ', the ',
                b('group'),
                ' and ',
                b('everyone else'),
                '.',
              ),
              table(
                ['Letter', 'Meaning', 'Number'],
                [c('r'), 'read', '4'],
                [c('w'), 'write', '2'],
                [c('x'), 'execute', '1'],
              ),
              h(2, 'chmod numbers'),
              p('Add the numbers for each group. ', c('rwx'), ' is 7, ', c('r-x'), ' is 5:'),
              code('bash', 'chmod 750 script.sh'),
              callout(
                'warning',
                p(
                  c('chmod 777'),
                  ' lets anyone change the file. It is almost never what you want.',
                ),
              ),
              h(2, 'Summary'),
              ul('Three groups: owner, group, others.', 'r = 4, w = 2, x = 1.', [
                'Use ',
                c('chmod'),
                ' to change them.',
              ]),
            ],
          },
          {
            title: 'Processes',
            description: 'See what is running, and stop what should not be.',
            content: [
              h(2, 'Listing processes'),
              code('bash', 'ps aux | head\ntop'),
              h(2, 'Stopping a process'),
              p('Ask politely first with ', c('kill'), ', and only force it if that fails:'),
              code('bash', 'kill 4242\nkill -9 4242  # last resort'),
            ],
          },
        ],
      },
    ],
  },
  {
    title: 'CTF writeups',
    slug: 'ctf',
    description: 'How we solved capture-the-flag challenges. Hints first, answers hidden.',
    icon: '🚩',
    pages: [
      {
        title: 'Warmup: Hidden in plain sight',
        description: 'A beginner web challenge about reading the page source.',
        content: [
          table(['Category', 'Points', 'Difficulty'], ['Web', '50', 'Easy']),
          h(2, 'The challenge'),
          p(
            '“There is a flag on this page. You just have to look.” The page shows only a picture of a cat.',
          ),
          h(2, 'Hints'),
          spoiler('Hint 1', p('What does the browser receive that it does not show?')),
          spoiler('Hint 2', p('Try ', c('view-source:'), ' or your browser’s developer tools.')),
          h(2, 'Solution'),
          spoiler(
            'Show the solution',
            p('The page source contains an HTML comment near the end:'),
            code('html', '<!-- not the flag: look in /robots.txt -->'),
            p(c('/robots.txt'), ' lists a hidden path, and that page contains the flag.'),
          ),
          spoiler('Show the flag', code('plaintext', 'flag{always_read_the_source}')),
          callout(
            'tip',
            p(
              'Always check the page source, ',
              c('robots.txt'),
              ' and response headers first. They are free points.',
            ),
          ),
        ],
      },
    ],
  },
];
