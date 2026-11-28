// The rules for the schemas a database lists: which names can be listed (`schemaNameProblem`,
// which `bfloo init` asks by too), and that each is listed once (`listedSchemas`), found by reading
// the file's value as YAML gave it, so they report even where the schema found other problems

import { asKey, asName, asTyped, say, type Words } from '@bfloo/words';

import { keyPath, type Problem } from '../../lib/problems.ts';
import { isMapping } from '../../lib/utils/mapping.ts';
import type { YamlFile } from '../../lib/yaml/read.ts';
import { BFLOO_NAMESPACE, OWN_SCHEMAS } from '../../snapshot/constants.ts';

/**
 * Says why a schema's name can't be listed: the schemas no one lists are never compared, so a name
 * that starts with PostgreSQL's reserved prefix (`pg_`, as `pg_catalog` does), or is
 * `information_schema` or bfloo's own `bfloo`, would promise a comparison that never happens. Read
 * from `OWN_SCHEMAS`, the constant the snapshot leaves them out by, so the two are one rule. A
 * name is exact, as PostgreSQL stores it: nothing else is refused, a mixed-case name, a quote, a
 * dot or a space included.
 *
 * @param name - The schema's name, as written.
 * @returns Why it can't be listed, as a clause that follows the name; `undefined` when it can.
 */
export function schemaNameProblem(name: string): Words | undefined {
  // 1. PostgreSQL's reserved prefix
  if (name.startsWith(OWN_SCHEMAS.prefix)) {
    return say`bfloo never compares the schemas PostgreSQL keeps for itself, whose names start with ${asName(OWN_SCHEMAS.prefix)}`;
  }

  // 2. A name left out by name: bfloo's own, or PostgreSQL's information schema
  if (OWN_SCHEMAS.names.includes(name)) {
    return name === BFLOO_NAMESPACE
      ? say`it is the schema bfloo keeps its own tables in, which it never compares`
      : say`it is PostgreSQL's own, which bfloo never compares`;
  }
  return undefined;
}

/**
 * Finds every schema a database lists that can't be: a name `schemaNameProblem` refuses, and a
 * name listed twice (the second is the one it points at). Each points at the item, and its fix is
 * the list without the names refused or repeated, `schemas: [public]` when none is left.
 *
 * Says nothing where `databases` isn't a mapping, or a database's `schemas` isn't a list, or an
 * item isn't text: the schema reports those.
 *
 * @param file - The config, read as YAML.
 * @returns A problem for each such name, in the order of the file.
 */
export function listedSchemas({ value, at }: YamlFile): Problem[] {
  // 1. The databases, each with its list
  if (!isMapping(value) || !isMapping(value.databases)) {
    return [];
  }
  return Object.entries(value.databases).flatMap(([database, settings]) => {
    if (!isMapping(settings) || !Array.isArray(settings.schemas)) {
      return [];
    }
    const names: readonly unknown[] = settings.schemas;

    // 2. Each name judged: refused, or a repeat of one already seen
    const seen = new Set<unknown>();
    const found: { index: number; message: Words }[] = [];
    names.forEach((name, index) => {
      if (typeof name !== 'string') {
        return;
      }
      const refusal = schemaNameProblem(name);
      if (refusal !== undefined) {
        found.push({
          index,
          message: say`${asTyped(asName(name))} can't be listed in ${asKey('schemas')}: ${refusal}.`
        });
      } else if (seen.has(name)) {
        found.push({
          index,
          message: say`${asTyped(asName(name))} is listed twice in ${asKey('schemas')}: list each schema once.`
        });
      }
      seen.add(name);
    });

    // 3. The fix: the names that stand, as the line to write
    const refused = new Set(found.map(({ index }) => index));
    const standing = names.filter(
      (name, index): name is string => typeof name === 'string' && !refused.has(index)
    );
    const listed = (standing.length === 0 ? ['public'] : standing).map(flowText).join(', ');
    return found.map(({ index, message }) => {
      const path = ['databases', database, 'schemas', index];
      return { ...at(path).value, path: keyPath(path), message, fix: [`schemas: [${listed}]`] };
    });
  });
}

// A schema's name as YAML writes it in a flow list: bare when it reads back as the same text,
// in double quotes otherwise (a quote, a dot, a space, a word YAML reads as another kind)
function flowText(name: string): string {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !/^(null|true|false)$/i.test(name)
    ? name
    : JSON.stringify(name);
}
