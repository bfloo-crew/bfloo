// Test only: what the specs import from the harness (docs/testing/)

export { eventually, type EventuallyOptions } from './eventually.ts';
export { createRepo, git, gitEnvironment } from './git.ts';
export {
  CONTAINER_LANE,
  COUNT_ONLY_VARIABLE,
  type ExpiredCertificate,
  imagesFrom,
  LANE_VARIABLE,
  laneLineOf,
  laneOfPass,
  NOTES_VARIABLE,
  POSTGRES_MAJORS,
  PRIMARY_MAJOR,
  PROGRESS_FAILURE_LOG,
  PROGRESS_FAILURES,
  PROGRESS_FILE,
  PROGRESS_FILES,
  PROGRESS_LANE,
  PROGRESS_TEST,
  type PostgresMajor,
  PROGRESS_VARIABLE,
  QUICK_LANE,
  type ServerTls,
  TEST_ROLE_PREFIX,
  VERSIONS_VARIABLE
} from './harness-env.ts';
export { describeOptIn } from './opt-in.ts';
export {
  describePostgres,
  forMajor,
  freshDatabase,
  serverTls,
  testRole,
  type DatabaseConnection,
  type PostgresSuiteOptions,
  type TestDatabase
} from './postgres.ts';
export { bflooBinary, runBfloo, runProcess, type ProcessRun, type RunOptions } from './process.ts';
export { standInServer } from './stand-in.ts';
export { tempFolder } from './temp-folder.ts';
