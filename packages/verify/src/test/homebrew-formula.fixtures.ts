// Test only: a release's `SHA256SUMS` and the formula written from it, for
// homebrew-formula.unit.spec.ts and homebrew-formula-write.integration.spec.ts

// The checksum of a file made of one hexadecimal digit repeated, so each file's is its own
function hash(digit: string): string {
  return digit.repeat(64);
}

/**
 * The `SHA256SUMS` of release `v0.1.0` as `sha256sum` writes it: a line for each archive in the
 * platform table's order, then `install.sh`, each with a checksum of its own.
 */
export const SUMS = [
  `${hash('a')}  bfloo-darwin-arm64.tar.gz`,
  `${hash('b')}  bfloo-darwin-x64.tar.gz`,
  `${hash('c')}  bfloo-linux-x64.tar.gz`,
  `${hash('d')}  bfloo-linux-arm64.tar.gz`,
  `${hash('e')}  install.sh`,
  ''
].join('\n');

/**
 * The formula of `v0.1.0` made from {@link SUMS} and an Apache-2.0 licence, written out in full
 * and not computed, so a change to the generator's text shows as a change here. A final release's
 * has no `version` line: Homebrew reads the version from the addresses.
 */
export const FORMULA = `class Bfloo < Formula
  desc "Reviews database migrations on a throwaway PostgreSQL"
  homepage "https://github.com/bfloo-crew/bfloo"
  license "Apache-2.0"

  on_macos do
    on_arm do
      url "https://github.com/bfloo-crew/bfloo/releases/download/v0.1.0/bfloo-darwin-arm64.tar.gz"
      sha256 "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
    end
    on_intel do
      url "https://github.com/bfloo-crew/bfloo/releases/download/v0.1.0/bfloo-darwin-x64.tar.gz"
      sha256 "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/bfloo-crew/bfloo/releases/download/v0.1.0/bfloo-linux-arm64.tar.gz"
      sha256 "dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd"
    end
    on_intel do
      url "https://github.com/bfloo-crew/bfloo/releases/download/v0.1.0/bfloo-linux-x64.tar.gz"
      sha256 "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"
    end
  end

  def install
    bin.install "bfloo"
  end

  test do
    assert_equal version.to_s, shell_output("#{bin}/bfloo --version").strip
  end
end
`;
