// The one table of the platforms a release is built for, and the Bun version every one of them is
// built on. The release workflow reads it to download each platform's pinned Bun, check the zip
// against its sha256, build with `packages/cli/scripts/build.ts` and run the binary on the
// platform's own runner, and the install script's spec reads it for the platforms and assets the
// script must name; it is data and small pure functions, so a spec can hold it to its rules

/**
 * The Bun version the release binaries are built on, which is the repository's own: the specs hold
 * it equal to `packageManager` in the root package.json.
 */
export const RELEASE_BUN_VERSION = '1.5.0';

/**
 * One platform a release is built for.
 */
export type ReleaseTarget = {
  /** The platform's name, as the release's tooling and logs call it: `linux-arm64`. */
  platform: string;
  /** The release asset's name, without a version in it: `bfloo-<platform>.tar.gz`. */
  asset: string;
  /** Bun's zip for the platform. Bun writes aarch64 in a zip's name and arm64 in a target's. */
  bunZip: string;
  /** The folder inside Bun's zip that holds the `bun` executable. */
  bunZipFolder: string;
  /** The sha256 of Bun's zip, 64 lowercase hexadecimal characters, from Bun's SHASUMS256.txt. */
  bunZipSha256: string;
  /** Bun's `--target` name, which `scripts/build.ts` passes to the compile. */
  bunTarget: string;
  /** The GitHub runner that runs the built binary, on the platform's own operating system. */
  runner: string;
  /** For a Linux platform, the highest glibc version the binary may need; `undefined` otherwise. */
  glibcFloor: string | undefined;
  /**
   * For a macOS platform, whether the release's ad-hoc signature may keep the hardened-runtime
   * flag (`RUNTIME`): `release-signature.ts` refuses it where this is `false`. `undefined` for a
   * platform that is not macOS, which has no signature to check.
   */
  signatureAllowsRuntime: boolean | undefined;
};

/**
 * Every platform a release is built for, in the order a release lists them: `darwin-arm64`,
 * `darwin-x64`, `linux-x64`, `linux-arm64`.
 *
 * The plain x64 zips and not `-baseline`: they hold the same executable in Bun 1.5.0 (measured
 * 2026-12-29), and an x64 binary needs a CPU with SSE4.2 (Intel since 2008, AMD since 2011). The
 * sha256 values are Bun's own, from SHASUMS256.txt of the release bun-v1.5.0 (fetched 2026-12-29),
 * and the same as GitHub's digests of the release's assets. A Linux binary needs at most glibc
 * 2.17 (measured 2026-12-29 on both Linux builds, with Bun 1.5.0) and no libstdc++ name:
 * `glibc.ts` checks both. A macOS binary carries the ad-hoc signature `rcodesign` makes, which
 * `release-signature.ts` checks; the x64 one keeps Bun's hardened-runtime flag after the re-sign
 * (measured 2026-12-29 with Bun 1.5.0 and rcodesign 0.29.0), the arm64 one has none.
 */
export const RELEASE_TARGETS: readonly ReleaseTarget[] = [
  {
    platform: 'darwin-arm64',
    asset: 'bfloo-darwin-arm64.tar.gz',
    bunZip: 'bun-darwin-aarch64.zip',
    bunZipFolder: 'bun-darwin-aarch64',
    bunZipSha256: 'f194c2c97c18cf3b1e55b5be86bcc6f31d8fb614e196da266986df44027e6e67',
    bunTarget: 'bun-darwin-arm64',
    runner: 'macos-26',
    glibcFloor: undefined,
    signatureAllowsRuntime: false
  },
  {
    platform: 'darwin-x64',
    asset: 'bfloo-darwin-x64.tar.gz',
    bunZip: 'bun-darwin-x64.zip',
    bunZipFolder: 'bun-darwin-x64',
    bunZipSha256: '02fc11bf84ae4fc0ff8b63e744f4e25599a277109e144f65b0e2f491bc9e29d5',
    bunTarget: 'bun-darwin-x64',
    runner: 'macos-15-intel',
    glibcFloor: undefined,
    signatureAllowsRuntime: true
  },
  {
    platform: 'linux-x64',
    asset: 'bfloo-linux-x64.tar.gz',
    bunZip: 'bun-linux-x64.zip',
    bunZipFolder: 'bun-linux-x64',
    bunZipSha256: 'a88270d43012c3dd0bf41f1977af753851c383b179c889ae1dba822c43533b8e',
    bunTarget: 'bun-linux-x64',
    runner: 'ubuntu-24.04',
    glibcFloor: '2.17',
    signatureAllowsRuntime: undefined
  },
  {
    platform: 'linux-arm64',
    asset: 'bfloo-linux-arm64.tar.gz',
    bunZip: 'bun-linux-aarch64.zip',
    bunZipFolder: 'bun-linux-aarch64',
    bunZipSha256: '24f0230bcb70747cf48920197a22ba4e057d67636381a3a764b6a77f7062f159',
    bunTarget: 'bun-linux-arm64',
    runner: 'ubuntu-24.04-arm',
    glibcFloor: '2.17',
    signatureAllowsRuntime: undefined
  }
];

/**
 * Finds a platform's row.
 *
 * @param platform - The platform's name, as {@link ReleaseTarget.platform} spells it.
 * @returns The row, or `undefined` when the table has no such platform.
 */
export function releaseTarget(platform: string): ReleaseTarget | undefined {
  return RELEASE_TARGETS.find((target) => target.platform === platform);
}

/**
 * Writes the table as lines a shell can read, one per platform, for the release workflow's build
 * job, so the workflow never holds a copy of the table.
 *
 * @param targets - The rows to write, in the order they are listed.
 * @returns One line per row, its seven fields separated by a tab, in this order: the platform, the
 * asset, the address of Bun's zip ({@link bunZipUrl}), the zip's sha256, the folder inside the
 * zip, Bun's `--target` name and the glibc floor, which is `-` for a platform that has none.
 */
export function releaseTargetLines(targets: readonly ReleaseTarget[]): string[] {
  return targets.map((target) =>
    [
      target.platform,
      target.asset,
      bunZipUrl(target),
      target.bunZipSha256,
      target.bunZipFolder,
      target.bunTarget,
      target.glibcFloor ?? '-'
    ].join('\t')
  );
}

/**
 * Says where Bun publishes a platform's zip, for the pinned version.
 *
 * @param target - The platform's row.
 * @returns The zip's address on Bun's GitHub releases, the release `bun-v<version>`.
 */
export function bunZipUrl(target: ReleaseTarget): string {
  return `https://github.com/oven-sh/bun/releases/download/bun-v${RELEASE_BUN_VERSION}/${target.bunZip}`;
}
