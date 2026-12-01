import { spawnSync } from 'node:child_process';
import { createServer } from 'vite';

const agent = process.argv.includes('--agent');
process.env.CALENDAR_PROFILE = agent ? 'agent' : 'developer';
const build = spawnSync(process.execPath, ['scripts/build-bridge.mjs'], { stdio: 'inherit' });
if (build.status !== 0) process.exit(build.status ?? 1);
const server = await createServer({ server: { host: '127.0.0.1', port: agent ? 4002 : 4001, strictPort: true } });
await server.listen();
server.printUrls();
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => { await server.close(); process.exit(0); });
