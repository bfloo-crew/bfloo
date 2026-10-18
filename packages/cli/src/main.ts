// The entry point of `bfloo`: reads what the process was given, runs it, writes what came back to
// each stream and exits with its code. Everything else is a value, worked out in cli.ts

import { run } from './cli.ts';
import { COMMANDS } from './commands.ts';
import { render, wantsColour } from './output.ts';

const outcome = await run(process.argv.slice(2), COMMANDS, {
  cwd: process.cwd(),
  shell: process.env
});

// A reader that stops early, as `bfloo --help | head -1` does, closes the pipe. What is left
// unwritten is unwanted, and the run still ends with its own code: unheard, the closed pipe would
// end it with a stack trace and exit code 1, which says a check failed
for (const stream of [process.stdout, process.stderr]) {
  stream.on('error', (error) => {
    if (!('code' in error && error.code === 'EPIPE')) {
      throw error;
    }
  });
}

for (const [stream, text] of [
  [process.stdout, outcome.stdout],
  [process.stderr, outcome.stderr]
] as const) {
  stream.write(render(text, wantsColour({ isTTY: stream.isTTY === true, env: process.env })));
}

// Set, never passed to process.exit: in Bun, an exit right after a large write to a pipe cuts the
// output short (seen at 64 KB and at 128 KB, Bun 1.4.3, 2026-10-18), while setting the code lets
// the process end once every write is out
process.exitCode = outcome.exitCode;
