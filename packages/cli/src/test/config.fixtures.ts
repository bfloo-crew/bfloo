// Test only: a config with no problem, for the specs that need a sound project
// (program/run.integration.spec.ts, project/load.integration.spec.ts)

/** The text of a `bfloo/config.yaml` with no problem: one database, one environment reaching it. */
export const SOUND =
  'databases:\n  main: { file: main.yaml }\n' +
  'environments:\n  local:\n    connections:\n      main: { url: { env: DATABASE_URL } }\n';
