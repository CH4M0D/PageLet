/**
 * `npm run dev`: rebuilds client assets and restarts the server on change.
 * Both processes share this terminal; Ctrl+C stops both.
 */
import { spawn, type ChildProcess } from 'node:child_process';

const children: ChildProcess[] = [
  spawn('npx', ['tsx', 'scripts/build-client.ts', '--watch'], { stdio: 'inherit', shell: true }),
  spawn('npx', ['tsx', 'watch', '--clear-screen=false', 'src/server.ts'], {
    stdio: 'inherit',
    shell: true,
  }),
];

const stop = (): void => {
  for (const child of children) child.kill();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
