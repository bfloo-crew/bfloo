// The registry of every command, in the order `bfloo --help` lists them. Each command is a
// folder of its own beside this file, and none imports another

import type { Command } from '../program/types.ts';
import { ENV } from './env/command.ts';
import { GATE } from './gate/command.ts';
import { INIT } from './init/command.ts';
import { LICENSES } from './licenses/command.ts';
import { PING } from './ping/command.ts';
import { REVIEW } from './review/command.ts';

/**
 * Every command, by the name typed after `bfloo`, in the order `bfloo --help` lists them: `init`
 * first, as a project starts there, and `licenses` last, as no project needs it.
 */
export const COMMANDS: ReadonlyMap<string, Command> = new Map<string, Command>([
  ['init', INIT],
  ['env', ENV],
  ['ping', PING],
  ['review', REVIEW],
  ['gate', GATE],
  ['licenses', LICENSES]
]);
