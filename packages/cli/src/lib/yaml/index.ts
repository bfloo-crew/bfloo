// lib/yaml: YAML 1.2 read with the place of every key and value, refusing what isn't plain. Its
// files, as a text flows through them: constants.ts (the depth limit), refusals.ts (what is never
// read), keys.ts (where each key is written), read.ts (the reading). It imports only
// lib/problems.ts and lib/utils, and the `yaml` package

export { readYaml, type YamlFile } from './read.ts';
