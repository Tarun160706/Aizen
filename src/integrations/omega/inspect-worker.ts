import { alphabetical } from '../../shared/ordering.ts';
import { lstat } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

// Fixed, trusted leaf process. No subprocesses, user paths or executable input.
process.stderr.write(`${process.pid}\n`);
let input = '';
for await (const chunk of process.stdin) {
  input += chunk;
  if (input.length > 256) throw new Error('Invalid input');
}
const { operation } = JSON.parse(input);
switch (operation) {
  case 'inspect': {
    const file = await lstat('input.txt');
    if (!file.isFile() || file.size > 65536) throw new Error('Expected small regular file');
    process.stdout.write(JSON.stringify({
      bytes: file.size,
      cwd: process.cwd(),
      environment: Object.keys(process.env).filter(key => process.env[key]).toSorted(alphabetical),
    }));
    break;
  }
  // Bounded protocol probes for the supervision integration tests.
  case 'wait': await delay(8000); break;
  case 'invalid': process.stdout.write('{'); break;
  case 'overflow': process.stdout.write('x'.repeat(8192)); break;
  default: process.exitCode = 1;
}
