#!/usr/bin/env node
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const PACKAGES = ["core", "client", "express", "hono"];
const [bump = "patch"] = process.argv.slice(2);

const run = (cmd) => execSync(cmd, { stdio: "inherit" });
const capture = (cmd) => execSync(cmd).toString().trim();
const manifestPath = (pkg) => `packages/${pkg}/package.json`;
const readManifest = (pkg) =>
  JSON.parse(readFileSync(manifestPath(pkg), "utf8"));
const writeManifest = (pkg, data) =>
  writeFileSync(manifestPath(pkg), `${JSON.stringify(data, null, 2)}\n`);

if (capture("git status --porcelain")) {
  console.error("Working tree is not clean. Commit or stash changes first.");
  process.exit(1);
}

const branch = capture("git rev-parse --abbrev-ref HEAD");
if (branch !== "main") {
  console.error(`Releases must be cut from main (currently on ${branch}).`);
  process.exit(1);
}

const currentVersions = new Set(PACKAGES.map((p) => readManifest(p).version));
if (currentVersions.size !== 1) {
  console.error(
    `Package versions are out of sync: ${[...currentVersions].join(", ")}. Sync them before releasing.`,
  );
  process.exit(1);
}

run(`npm version --workspace=@routepact/core --no-git-tag-version ${bump}`);
const version = readManifest("core").version;

for (const pkg of PACKAGES.filter((p) => p !== "core")) {
  const m = readManifest(pkg);
  m.version = version;
  if (m.dependencies?.["@routepact/core"]) {
    m.dependencies["@routepact/core"] = `^${version}`;
  }
  writeManifest(pkg, m);
}

run("npm install --package-lock-only --silent");

const tag = `v${version}`;
run(`git commit -am "release: ${tag}"`);
run(`git tag -a ${tag} -m "release ${tag}"`);

console.log(`\nCreated tag ${tag}.`);
console.log("Push with:  git push --follow-tags");
