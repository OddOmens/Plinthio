# Releasing Plinthio

Releases are driven by git tags. Pushing `vX.Y.Z` builds and publishes the Docker image
(`ghcr.io/oddomens/plinthio`) for x86-64 and ARM, creates the GitHub Release, and — through
the update check — puts the "new version available" banner in front of every admin.

## Day to day

- Work on a branch, open a pull request into `main`. CI runs the backend tests, the
  frontend build and a Docker build on every PR.
- As part of each PR, add a line to **`## [Unreleased]`** in `CHANGELOG.md` under
  *Added*, *Changed* or *Fixed*, written for users rather than developers.
- Merge with **Squash and merge** so `main` reads as one commit per change.
- `main` should always be releasable. Nothing reaches users until you tag.

## Picking the version

| Change since the last release | Bump | Example |
| --- | --- | --- |
| Only bug fixes | patch | 1.2.0 → 1.2.1 |
| New features, nothing users must do | minor | 1.2.1 → 1.3.0 |
| Users must change something (config, volumes, removed feature, an irreversible migration) | major | 1.3.0 → 2.0.0 |

Each number counts on its own, so after 1.9.0 the next minor is **1.10.0**, then 1.11.0, and
so on. 2.0.0 is only for a release that needs users to change something.

For something you'd like tested first, use a pre-release: `1.3.0-beta.1`. It gets only its
exact image tag — `latest`, `1` and `1.3` don't move — and is marked pre-release on GitHub,
so the update banner ignores it.

## Cutting a release

```bash
git checkout main && git pull
npm run release:version -- 1.3.0   # updates all package.json/lockfiles + dates the changelog
git diff                            # check CHANGELOG.md reads well — it becomes the release notes
git commit -am "Release v1.3.0"
git tag v1.3.0
git push origin main v1.3.0
```

Watch the **Release** workflow in the Actions tab (about 15 minutes, mostly the ARM build).
It refuses to publish if the tag and `package.json` disagree, the changelog has no
section for the version, or the tagged commit isn't in `main`'s history (so push `main`
with the tag, as above, and tag pre-releases on `main` too).

Each published image carries a signed record of the workflow run and commit that built it,
plus a list of its contents (SBOM). To check one:

```bash
gh attestation verify oci://ghcr.io/oddomens/plinthio:1.3.0 --owner OddOmens
```

The actions the workflows use are pinned to exact commits (the version is in the comment
after each); Dependabot proposes the bumps. When adding an action, pin it the same way.

## One-time setup

- After the very first release, open the package at
  `github.com/orgs/OddOmens/packages/container/plinthio/settings` and set its visibility to
  **Public** — new GHCR packages start private, and users can't pull a private image.
- Branch protection: done with rulesets (Settings → Rules). **Protect main** requires a pull
  request, the maintainer's review (CODEOWNERS) and the three CI checks; **Protect release
  tags** lets only admins create, move or delete `v*` tags. Admins can bypass both, so a
  release commit and tag can still be pushed straight to `main`. If a CI job is renamed or
  added, update the required checks in the ruleset.
- **Built-in TMDB key:** the release workflow builds the image with the repository secret
  `TMDB_BUILTIN_KEY` (Settings → Secrets and variables → Actions). Use a TMDB key registered
  for Plinthio itself, not a personal one. It can be read from the published image, the same
  as Jellyfin's, and is only allowed under TMDB's non-commercial terms while Plinthio is free.
  To replace it, update the secret and cut a release; servers with their own key are
  unaffected. Without the secret, images have no built-in key and admins must paste one.
  The Mac and Windows server app gets the same key from the same secret.
- **Plinthio Server app (macOS and Windows):** `.github/workflows/server-app.yml` builds it on
  every tag, installs it on a Mac and a Windows runner, runs the smoke test, and attaches
  `Plinthio-Server-<version>-macOS.dmg` and `-Windows-setup.exe` to the release (it waits for
  release.yml to create it), under versioned names and as `Plinthio-Server-macOS.dmg` /
  `Plinthio-Server-Windows-setup.exe` for `/releases/latest/download/…` links, with
  `Plinthio-Server-SHA256SUMS.txt`. To sign and notarize the Mac app, add these secrets:
  `APPLE_CERTIFICATE` (the Developer ID Application certificate as a base64 `.p12`),
  `APPLE_CERTIFICATE_PASSWORD`, and for notarization an App Store Connect API key (App Store
  Connect → Users and Access → Integrations → Team Keys, role Developer): `APPLE_API_ISSUER`
  (the issuer ID), `APPLE_API_KEY_ID` (the key ID) and `APPLE_API_KEY_P8` (the contents of the
  downloaded `AuthKey_….p8`). No Apple ID or password is used, and the signing identity and
  team come from the certificate. Without them the Mac app is signed ad hoc and people have to
  choose **Open Anyway** once. The Windows installer is unsigned for now, so SmartScreen asks
  once too.

## If a release is bad

Ship a fix as the next patch (1.3.1) — don't delete or move a published tag; people may
already be running it. If you need to stop the banner pointing at it meanwhile, mark the
GitHub Release as a pre-release: the update check skips pre-releases.
