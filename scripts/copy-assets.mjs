// tsc only emits .js files. The server also reads SQL migrations and Eta views
// at runtime, so copy them next to the compiled code in dist/.
import { cpSync } from 'node:fs';

for (const dir of ['db/migrations', 'views']) {
  cpSync(`src/${dir}`, `dist/${dir}`, { recursive: true });
}
