# Releasing

Each package is released independently. A git tag triggers GitLab CI, which builds, verifies, and publishes that one package to npm.

## Cutting a release

From `main`, with a clean working tree:

```bash
npm run release -- core patch     # or: client | express | hono
                                  # bump: patch | minor | major | <explicit version>
```

The script will:

1. Bump the version in `packages/<pkg>/package.json`.
2. Commit the bump as `release(<pkg>): <version>`.
3. Create the tag `@routepact/<pkg>@<version>`.

Then push:

```bash
git push --follow-tags
```

GitLab CI sees the tag, runs the test suite, builds all workspaces, and publishes the matching package to npm. Trusted publishing automatically attaches a [provenance attestation](https://docs.npmjs.com/generating-provenance-statements), giving you the verified badge on npmjs.com.

## Notes

- The publish job re-checks that the tag version matches the package's `package.json` version, then runs `npm publish --workspace=@routepact/<pkg> --access public`.
- npm's `prepublishOnly` hook rebuilds locally if someone publishes by hand — `dist/` can't go stale.
- To redo a failed release, delete the tag (`git tag -d` + `git push --delete origin <tag>`), fix, and re-tag. npm itself will reject republishing an already-published version.
- Trusted publishing requires npm CLI ≥ 11.5; the pipeline runs on `node:24-alpine` which ships with npm 11.
