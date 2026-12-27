# Contributing to the CAVS SDKs

Thanks for your interest in improving the CAVS SDKs! This repository is a
**monorepo** of the official client SDKs and integrations for
[CAVS Hub](https://github.com/Bit-Lake-Lab/cavs-hub). This guide explains how to set
up, make a change, and open a pull request.

## Ground rules

- Be respectful and constructive — this project follows a
  [Code of Conduct](CODE_OF_CONDUCT.md).
- By contributing, you agree that your contributions are licensed under the
  project's [Apache License 2.0](LICENSE).
- Keep pull requests focused: one logical change per PR. Do not mix changes to
  different SDKs unless they share a contract change.
- All SDKs implement the same behaviour, defined in [`CONTRACT.md`](CONTRACT.md).
  A change that affects the wire contract must update `CONTRACT.md`, the shared
  vectors in `spec/contract/`, **and every affected SDK** in the same PR.

## Repository layout

```
python/                 # `cavs`            — Python SDK
typescript/             # `@bitlakelab/cavs-hub`       — TypeScript/JavaScript SDK
integrations/
  github-action/        # cavs upload-artifact GitHub Action
spec/
  openapi.yaml          # machine-readable API contract
  contract/             # language-neutral behavioural test cases + shared vectors
docs/                   # documentation (per SDK + per integration)
landing/                # the static landing site (GitHub Pages)
testing/                # local Hub stack + the cross-SDK contract runner
```

## Getting set up

You only need the toolchain for the SDK you are changing.

**Python SDK** (`python/`) — Python 3.9+:
```sh
cd python
python -m pip install -e ".[dev]"
ruff check . && mypy src && pytest --cov=cavs --cov-fail-under=90
```

**TypeScript SDK** (`typescript/`) — Node 18+:
```sh
cd typescript
npm ci
npm run lint && npm run typecheck && npm test
```

**GitHub Action** (`integrations/github-action/`) — Node 20+:
```sh
cd integrations/github-action
npm ci && npm test && npm run build
```

## Development workflow

1. **Fork** the repository and create a topic branch from `main`:
   ```sh
   git checkout -b fix/short-description
   ```
2. **Make your change.** Keep the diff minimal and match the surrounding style.
3. **Run the checks locally** — CI enforces them, so run them before pushing
   (see the per-SDK commands above).
4. **Add or update tests** for behaviour changes. Bug fixes come with a
   regression test; new features with coverage of the happy path and the main
   failure modes. Every SDK must stay at **≥90% line coverage**.
5. **Commit** with a clear message: a short imperative summary line, then a body
   explaining the *why* if it isn't obvious.
6. **Push** to your fork and **open a pull request** against `main`.

## Pull request checklist

Before requesting review, confirm:

- [ ] Lint, type-check and tests pass for every SDK you touched
- [ ] Coverage stays ≥90% for the changed SDK
- [ ] Tests cover the change
- [ ] If the wire contract changed: `CONTRACT.md` + `spec/contract/` + every
      affected SDK are updated together
- [ ] Documentation is updated (`docs/`, SDK README, or doc-comments) if behaviour
      or interfaces changed
- [ ] The PR description explains what changed and why

CI runs lint, type-check, unit tests, and the cross-SDK contract runner on every
PR. A PR needs green CI and a maintainer review to be merged.

## Reporting bugs and proposing features

Open an issue with:

- **Bugs**: what you did, what you expected, what happened, which SDK and version,
  and your environment. A minimal reproduction is ideal.
- **Features**: the problem you're trying to solve and, if you have one, a sketch
  of the approach. For anything large, please open an issue to discuss before
  writing a lot of code.

Do **not** report security issues in public — see the [Security policy](SECURITY.md).

## Releases

Releases are cut by the maintainer, not by merging. When a set of changes is
ready, the maintainer tags a per-SDK version (e.g. `python-v0.2.0`,
`ts-v0.2.0`); the release workflow then builds and publishes the package
(PyPI / npm). You don't need to bump versions in your PR unless asked.
