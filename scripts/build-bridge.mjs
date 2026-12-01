import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

if (process.platform !== 'darwin') throw new Error('The calendar bridge requires macOS.');
const root = resolve('.local/CalendarBridge.app/Contents');
const source = resolve('native/CalendarBridge.swift');
const plist = readFileSync('native/Info.plist');
const hash = createHash('sha256').update(readFileSync(source)).update(plist).digest('hex');
const stamp = resolve('.local/bridge-build-hash');
if (existsSync(stamp) && readFileSync(stamp, 'utf8') === hash && existsSync(`${root}/MacOS/CalendarBridge`)) process.exit(0);
mkdirSync(`${root}/MacOS`, { recursive: true, mode: 0o700 });
writeFileSync(`${root}/Info.plist`, plist);
for (const [cmd, args] of [
  ['xcrun', ['swiftc', '-module-cache-path', resolve('.local/swift-cache'), source, '-o', `${root}/MacOS/CalendarBridge`]],
  ['codesign', ['--force', '--sign', '-', resolve('.local/CalendarBridge.app')]],
]) {
  const result = spawnSync(cmd, args, { stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
writeFileSync(stamp, hash);
