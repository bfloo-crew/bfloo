// Test only: a program that takes the throwaway database's lock and holds it until it is killed,
// for the spec that kills a holder (pipeline/pooler-lock.docker.spec.ts), run with bun by its
// absolute path: `bun lock-holder.fixtures.ts`. It reads the database from $HOLD_HOST, $HOLD_PORT,
// $HOLD_DATABASE, $HOLD_USER and $HOLD_PASSWORD, and prints `held` once it has the lock, or `taken`
// or `problem` and ends when it has not

import { takeLock } from '@bfloo/database/connection/lock';

import { REPLAY_LOCK_KEY } from '../pipeline/constants.ts';

// What the program can't run without, from the environment
function required(name: string): string {
  const value = process.env[name];
  if (value === undefined) {
    throw new Error(`${name} must be set`);
  }
  return value;
}

// The lock tried for, on the database given, as bfloo's own replay tries it
const taken = await takeLock(
  {
    host: required('HOLD_HOST'),
    port: Number(required('HOLD_PORT')),
    database: required('HOLD_DATABASE'),
    user: required('HOLD_USER'),
    password: required('HOLD_PASSWORD'),
    tls: { mode: 'disable', chosen: false },
    channelBinding: 'prefer',
    ignored: [],
    limits: { connect: 10_000, query: 10_000 }
  },
  REPLAY_LOCK_KEY
);

// What it got, told on the one line the spec waits for
if ('lock' in taken) {
  console.log('held');
  // Held until the process is killed: a timer keeps it running, and the lock with it
  setInterval(() => {}, 1_000_000);
} else {
  console.log('taken' in taken ? 'taken' : 'problem');
}
