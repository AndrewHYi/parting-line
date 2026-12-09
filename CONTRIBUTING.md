# Contributing

For an interview submission, branch from your fork’s current main, implement the TODOs in `src/index.ts`, run `npm run check` and follow the paired PR workflow. The upstream grader runs its own package scripts, tests and compiler settings against your submitted source. [Assignment and acceptance criteria](README.md) · [Submission skill](.agents/skills/submit-parting-line/SKILL.md)

For documentation, tooling or test maintenance, use a branch named `maintenance/<topic>`. The commit hook checks the staged starter on those branches. Changes to `src/index.ts` always run the candidate grade. Run the following from a clean checkout using Node.js 24.

```sh
npm ci
npx --no-install playwright install chromium
npm run check:starter
```

To reproduce the distributed package locally, run `npm pack`. This builds the JavaScript module and TypeScript declarations and writes an installable `.tgz` in the current directory. The `npm run test:pack` command installs an identical package layout in an empty consumer project and checks both entry points. The package is MIT licensed. [License](LICENSE)
