# Releasing

All four packages (`@routepact/core`, `@routepact/client`, `@routepact/express`, `@routepact/hono`) are versioned and released **in lockstep** — every release publishes a new version of all four. Their sibling `@routepact/core` dependency is automatically pinned to the matching version, so adapter@`X.Y.Z` is guaranteed to resolve core@`X.Y.Z`.

Releases are driven by pushing a `vX.Y.Z` git tag; GitHub Actions does the rest.

## One-time setup

For each of the four packages on npmjs.com → *Settings → Trusted Publisher → GitHub Actions*:

- Organization or user: `lmr5k`
- Repository: `routepact`
- Workflow filename: `ci.yml`

## Cutting a release

From `main`, with a clean working tree:

```bash
npm run release -- patch   # or: minor | major | <explicit version, e.g. 0.2.0>
```

The script will:

1. Refuse to run on a dirty tree or off `main`.
2. Verify all four packages are currently at the same version.
3. Bump `@routepact/core` to the new version (via `npm version`).
4. Write that same version into `client`, `express`, and `hono`, and tighten their `@routepact/core` dependency range to `^<new-version>`.
5. Sync `package-lock.json`.
6. Commit as `release: v<new-version>` and create the tag `v<new-version>`.

Then push:

```bash
git push --follow-tags
```

GitHub Actions sees the tag, runs the test suite, builds all workspaces, and publishes all four packages — `core` first, then the adapters — with provenance attached automatically via trusted publishing.

## Notes

- The publish job re-checks that the tag version matches every package's `package.json` version before publishing anything; mismatch fails the job immediately.
- `prepublishOnly` in each package rebuilds `dist/` if someone publishes by hand — `dist/` can't go stale.
- The publish loop is idempotent: it skips any package already published at the target version. If a publish run fails partway, just re-run the failed jobs of the workflow run — already-published packages are skipped, missing ones get published.
- To redo a release under a *new* version, delete the tag (`git tag -d v<version>` + `git push --delete origin v<version>`), fix, and cut a new one.
- Trusted publishing requires npm CLI ≥ 11.5; the publish job updates npm to the latest version before publishing.
