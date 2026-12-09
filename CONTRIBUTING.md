# Contributing

For an interview submission, branch from your fork’s current main, work through the TODOs in `src/index.ts` with `npm run step -- METHOD`, run `npm run check` and follow the paired PR workflow. The upstream grader runs its own package scripts, tests and compiler settings against your submitted source. Optional static imports use the reviewed libraries and exact versions in the upstream lockfile. The repository owner can submit a reference implementation on a regular branch in this repository using the same grade. Pair each method with its own browser test in `test/candidate/<method>.js` and use one conventional commit per pair. [Assignment and acceptance criteria](README.md) · [Submission skill](.agents/skills/submit-seep/SKILL.md)

For documentation, tooling or test maintenance, use a branch named `maintenance/<topic>`. The commit hook checks the staged starter on those branches. For an upstream change to the starter API, update the TODOs and their tests together. Submit solutions from a regular feature branch as nine commits, each changing `src/index.ts` and adding the corresponding test. Keep tooling changes on a canonical-repository maintenance branch. External documentation PRs can run the trusted starter check. Run the following from a clean checkout using Node.js 24.

```sh
npm ci
npx --no-install playwright install chromium
npm run check:starter
```

To reproduce the distributed package locally, run `npm pack`. This builds the JavaScript module and TypeScript declarations and writes an installable `.tgz` in the current directory. The `npm run test:pack` command installs an identical package layout in an empty consumer project and checks both entry points. The package is MIT licensed. [License](LICENSE)
