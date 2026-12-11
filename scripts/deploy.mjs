// Publishes build/ to the gh-pages branch as its whole contents (2026-12-11).
//
// `gh-pages -d build` crashed on Windows (spawn ENAMETOOLONG: it removes the
// old files with one `git rm` naming every one of them), so deploys ran it
// add-only (-a). That never removed an old build's files: by 2026-12-11 the
// branch held 1.4 GB, over GitHub Pages' 1 GB limit, and publishing timed
// out. This builds the commit from build/ alone with git's own plumbing
// (a scratch index, write-tree, commit-tree), which passes no file names on
// the command line. Old builds stay in the branch's history.
//
// A tab still open on an older version may fail to load a chunk it hasn't
// loaded yet; the "new version is ready" banner has it reload.

import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const BRANCH = "gh-pages";
const REMOTE = "origin";
const buildDir = resolve("build");
if (!existsSync(join(buildDir, "index.html"))) {
  console.error("No build/index.html: run npm run build first.");
  process.exit(1);
}

const git = (args, env = {}) => execFileSync("git", args, { encoding: "utf8", env: { ...process.env, ...env } }).trim();

git(["fetch", "--quiet", REMOTE, BRANCH]);
const parent = git(["rev-parse", `${REMOTE}/${BRANCH}`]);

// A scratch index, so the working tree and the real index aren't touched.
const scratch = mkdtempSync(join(tmpdir(), "deploy-"));
const index = { GIT_INDEX_FILE: join(scratch, "index") };
try {
  git(["--work-tree", buildDir, "add", "--all", "--force", "."], index);
  const tree = git(["write-tree"], index);
  if (tree === git(["rev-parse", `${parent}^{tree}`])) {
    console.log("gh-pages already has this build.");
    process.exit(0);
  }
  const source = git(["rev-parse", "--short", "HEAD"]);
  const commit = git(["commit-tree", tree, "-p", parent, "-m", `Deploy ${source}`]);
  git(["push", REMOTE, `${commit}:refs/heads/${BRANCH}`]);
  console.log(`Published ${commit.slice(0, 7)} (from ${source}) to ${BRANCH}.`);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
