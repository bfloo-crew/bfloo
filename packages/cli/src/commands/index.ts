// commands: the registry of every command, in the order `bfloo --help` lists them. Each command is
// a folder of its own (command.ts, its run; report.ts, what it shows), and none imports another.
// It imports program, project, variables, output and lib/utils

import type { Command } from '../program/index.ts';
import { ENV } from './env/command.ts';

/** Every command, by the name typed after `bfloo`, in the order `bfloo --help` lists them. */
export const COMMANDS: ReadonlyMap<string, Command> = new Map<string, Command>([['env', ENV]]);
