// The shape of a rule across the config's file, which the registry lists and `readConfig` runs

import type { Problem } from '../../lib/problems.ts';
import type { YamlFile } from '../../lib/yaml/read.ts';

/** One rule across the config's file, and what is done with its problems. */
export interface ConfigRule {
  /** Finds the rule's problems in the file, read as YAML, in the order of the file. */
  check: (file: YamlFile) => Problem[];
  /**
   * Whether the rule says nothing where the schema already spoke of that value: a URL written as
   * `url` is one problem, not two.
   */
  yieldsToSchema: boolean;
}
