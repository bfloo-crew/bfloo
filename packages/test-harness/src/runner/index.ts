// Test only: runner, the test script's machinery, which only the script (run.ts) imports. Its
// files, as a run goes through them: plan.ts (what the run decides from facts), tls.ts (the
// certificates made for the run), container.ts (the PostgreSQL container it starts). Of the rest of
// the harness it imports only what the script tells the specs (`PostgresServer`, the variables)

export {
  dockerProblem,
  hasStopped,
  lastLines,
  pullImage,
  removeRunContainers,
  startPostgres,
  sweepLeftovers,
  waitUntilReady
} from './container.ts';
export {
  binaryPath,
  findBinarySpecs,
  findPostgresSpecs,
  imageFrom,
  inCi,
  POSTGRES_DOCKERFILE,
  runName,
  skipReport,
  testCommand
} from './plan.ts';
export { makeCertificates, opensslProblem } from './tls.ts';
