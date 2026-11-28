// Test only: the names of the test script's two lanes, as the stand-in `bfloo-test` (fake-tests.ts)
// says them; test-notes.integration.spec.ts holds them equal to the harness's own

/**
 * The name of the quick lane, which starts the line the stand-in says as the lane starts
 * (`QUICK_LANE` in the harness's harness-env.ts, which a spec holds equal).
 */
export const TEST_QUICK_LANE = 'Quick lane';

/**
 * The name of the container lane, likewise (`CONTAINER_LANE` in the harness's harness-env.ts, which
 * a spec holds equal).
 */
export const TEST_CONTAINER_LANE = 'Container lane';
