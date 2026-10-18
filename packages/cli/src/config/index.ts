// config: the format of bfloo/config.yaml, pure, text in and a config or every problem out. Its
// files: schema/ (the shape, mirroring the file's nesting: fixes, mappings, values, connection,
// file), rules.ts (what the schema can't see), read.ts (YAML, then the schema, then the rules). It
// imports lib/ only, and `zod`

export { readConfig } from './read.ts';
export { Config_ConnectionSchema } from './schema/connection.ts';
export { Config_Schema } from './schema/file.ts';
export { variablesIn } from './schema/values.ts';
