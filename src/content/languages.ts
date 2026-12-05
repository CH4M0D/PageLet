/**
 * The code languages pages can use, shared by the renderer and the editor
 * (no Node APIs here). Other names, from VS Code ("shellscript"), web pages
 * ("language-py") or Markdown fences ("```ts"), are mapped onto these.
 */

/** Language id → name shown on the block. */
export const CODE_LANGUAGES: Readonly<Record<string, string>> = {
  plaintext: 'Text',
  bash: 'Bash',
  shell: 'Shell',
  powershell: 'PowerShell',
  python: 'Python',
  c: 'C',
  cpp: 'C++',
  csharp: 'C#',
  java: 'Java',
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  go: 'Go',
  rust: 'Rust',
  php: 'PHP',
  ruby: 'Ruby',
  sql: 'SQL',
  asm: 'Assembly',
  html: 'HTML',
  css: 'CSS',
  json: 'JSON',
  yaml: 'YAML',
  toml: 'TOML',
  xml: 'XML',
  markdown: 'Markdown',
  diff: 'Diff',
  dockerfile: 'Dockerfile',
  nginx: 'Nginx',
  ini: 'INI',
};

/** Other common names for the languages above (lower case). */
const ALIASES: Readonly<Record<string, string>> = {
  text: 'plaintext',
  txt: 'plaintext',
  plain: 'plaintext',
  sh: 'bash',
  zsh: 'bash',
  shellscript: 'bash',
  console: 'shell',
  terminal: 'shell',
  ps: 'powershell',
  ps1: 'powershell',
  pwsh: 'powershell',
  py: 'python',
  python3: 'python',
  h: 'c',
  'c++': 'cpp',
  cc: 'cpp',
  hpp: 'cpp',
  cs: 'csharp',
  'c#': 'csharp',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  javascriptreact: 'javascript',
  node: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  typescriptreact: 'typescript',
  golang: 'go',
  rs: 'rust',
  rb: 'ruby',
  mysql: 'sql',
  postgres: 'sql',
  postgresql: 'sql',
  sqlite: 'sql',
  nasm: 'asm',
  x86asm: 'asm',
  assembly: 'asm',
  htm: 'html',
  xhtml: 'html',
  jsonc: 'json',
  json5: 'json',
  yml: 'yaml',
  svg: 'xml',
  md: 'markdown',
  patch: 'diff',
  docker: 'dockerfile',
  cfg: 'ini',
  conf: 'ini',
  properties: 'ini',
};

/** One of CODE_LANGUAGES for any name (case ignored); unknown names are plain text. */
export function codeLanguage(value: unknown): string {
  const name = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (Object.hasOwn(CODE_LANGUAGES, name)) return name;
  return Object.hasOwn(ALIASES, name) ? (ALIASES[name] ?? 'plaintext') : 'plaintext';
}
