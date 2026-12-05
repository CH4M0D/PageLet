/**
 * "Example documentation": a small manual for an imaginary command-line
 * tool, "lumen". It uses every kind of block, so new owners can see what
 * the site can do before they write anything.
 */
import {
  a,
  b,
  c,
  callout,
  code,
  h,
  hr,
  i,
  mark,
  ol,
  p,
  quote,
  s,
  spoiler,
  table,
  tasks,
  ul,
  type StarterSpace,
} from './nodes.js';

export const docsStarter: StarterSpace[] = [
  {
    title: 'Guides',
    slug: 'guides',
    description: 'Everything you need to install, configure and use lumen.',
    icon: '📘',
    pages: [
      {
        title: 'Getting started',
        description: 'What lumen is, and how these docs are organised.',
        content: [
          p(
            b('lumen'),
            ' is an imaginary tool that turns folders of photos into tidy albums. These pages are example content: edit them, or delete the whole space when you are ready to write your own.',
          ),
          h(2, 'How these docs work'),
          ul(
            'Pages live in spaces. This space is called “Guides”.',
            'Pages can contain other pages, as deep as you like.',
            [
              'Every page has a web address made from its title, like ',
              c('/guides/getting-started'),
              '.',
            ],
          ),
          callout(
            'tip',
            p(
              'Use the sidebar on the left to move between pages, and the list on the right to jump within a page.',
            ),
          ),
          h(2, 'Next steps'),
          p(
            'Start with ',
            a('Installation', '/guides/installation'),
            ', then read ',
            a('Configuration', '/guides/configuration'),
            '.',
          ),
        ],
      },
      {
        title: 'Installation',
        description: 'Install lumen on Linux, macOS or Windows.',
        content: [
          p('lumen runs anywhere with a recent version of Python. Pick your system below.'),
          h(2, 'Linux and macOS'),
          ol('Open a terminal.', ['Install lumen with ', c('pipx'), ':']),
          code('bash', 'pipx install lumen\nlumen --version', 'terminal'),
          h(2, 'Windows'),
          code('powershell', 'winget install lumen\nlumen --version', 'PowerShell'),
          callout(
            'warning',
            p('lumen needs Python 3.11 or newer. Check with ', c('python --version'), '.'),
          ),
          h(2, 'Checking it works'),
          p('Run ', c('lumen doctor'), '. Every line should end in ', b('ok'), '.'),
        ],
      },
      {
        title: 'Configuration',
        description: 'The settings file, and what each setting does.',
        content: [
          p('lumen reads its settings from ', c('lumen.toml'), ' in your photo folder.'),
          code(
            'toml',
            '[albums]\ngroup_by = "month"\ncover = "first"\n\n[export]\nformat = "webp"\nquality = 82',
            'lumen.toml',
          ),
          h(2, 'Settings'),
          table(
            ['Setting', 'Default', 'What it does'],
            [c('group_by'), c('"month"'), 'How photos are grouped into albums.'],
            [c('cover'), c('"first"'), 'Which photo becomes the album cover.'],
            [c('quality'), c('82'), 'Image quality from 1 to 100.'],
          ),
          callout('info', p('Settings you leave out use the default value.')),
        ],
        children: [
          {
            title: 'Advanced options',
            description: 'Settings most people never need.',
            content: [
              p('These options are for large libraries. Change them only if you have a reason to.'),
              h(2, 'Parallel workers'),
              code('toml', '[performance]\nworkers = 4', 'lumen.toml'),
              callout(
                'danger',
                p(
                  'Setting ',
                  c('workers'),
                  ' higher than your number of CPU cores makes lumen ',
                  i('slower'),
                  ', not faster.',
                ),
              ),
            ],
          },
        ],
      },
      {
        title: 'Writing pages',
        description: 'A tour of every block you can use.',
        content: [
          p(
            'This page shows each kind of block, so you can see how they look. Text can be ',
            b('bold'),
            ', ',
            i('italic'),
            ', ',
            s('struck through'),
            ', ',
            c('inline code'),
            ' or ',
            mark('highlighted'),
            ', and can contain ',
            a('links', 'https://example.com'),
            '.',
          ),
          h(2, 'Lists'),
          ul('A bulleted list', ['With ', b('formatting'), ' inside']),
          ol('A numbered list', 'Counts by itself'),
          tasks([true, 'A task list'], [false, 'With things still to do']),
          h(2, 'Callouts'),
          callout('info', p('A note: useful background.')),
          callout('tip', p('A tip: a better way to do something.')),
          callout('warning', p('A warning: something that can go wrong.')),
          callout('danger', p('Danger: something that can lose data.')),
          h(2, 'Expandable sections'),
          spoiler(
            'Click to show more',
            p('Hidden until a reader opens it. Good for long details, hints and answers.'),
          ),
          h(2, 'Quotes and dividers'),
          quote(p('Simple things should be simple, complex things should be possible.')),
          hr(),
          h(2, 'Code'),
          code('python', 'def greet(name: str) -> str:\n    return f"Hello, {name}!"', 'greet.py'),
          h(2, 'Tables'),
          table(
            ['Block', 'Good for'],
            ['Callout', 'Things readers must not miss'],
            ['Table', 'Comparing options'],
          ),
        ],
      },
    ],
  },
];
