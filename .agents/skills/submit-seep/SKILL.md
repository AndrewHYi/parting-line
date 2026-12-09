---
name: submit-seep
description: Submit a Seep take-home from a contributor’s fork, wait for its upstream contract tests, and propose that exact implementation for the public candidate gallery. Use when the candidate asks to submit or publish their solution.
---

# Submit Seep

Carry the candidate’s solution through two pull requests. The first grades the code. The second adds the passing version to the demo site. Keep the upstream assignment available for the next person.

## Prepare the assignment

Read the TODOs and HTTP contract in the assignment README. Use Node 24, npm, Git and an authenticated GitHub CLI. Run `gh auth status` and identify the contributor with `gh api user --jq .login`. Use their public fork. For a reference submission by the canonical repository owner, use an ordinary implementation branch in the upstream repository and open the PR against its main branch. The same nine source/test pairs, local hooks and upstream grade apply. For a new contributor fork, run:

```sh
gh repo fork AndrewHYi/seep --clone
cd seep
git switch -c my-uploader
npm ci
npx --no-install playwright install chromium
git config --local --get core.hooksPath
```

The hooks path should be `.githooks`. On Linux, add `--with-deps` to the Playwright install if browser system dependencies are missing. If the candidate already has a checkout, inspect its remotes, branch and changes first. Reuse their fork and branch. Keep work for other tasks intact.

Work through the README checkpoints in `src/index.ts`. A solution may use static imports from the reviewed roots `ky`, `nanoid` and `valibot`. The upstream lockfile supplies the versions and the trusted build bundles their browser code and licenses. Run `npm run step -- setup` to start, then the named test for each method as you implement it. Use `npm run steps` to see which checkpoints are passing. For each method, write one browser ES module in `test/candidate/<method>.js` exporting a default async function `(uploader, assert)`. Exercise the named method on the supplied instance and assert a meaningful result. Stage that new test with `src/index.ts` and commit with a conventional subject. Keep changes to the other checkpoint methods in their own commits. The staged snapshot hook verifies the passing authored tests and official checkpoints and confirms that remaining methods are still their original TODOs. Repeat for the nine methods. The last staged commit and the pre-push hook must pass the complete grade. Preserve all nine commits when opening or updating the assignment PR.

## Get a passing upstream grade

Push the implementation branch to the submitting repository. Open a PR from that branch to `AndrewHYi/seep:main`. Describe the behavior implemented and the local check. Reuse the existing assignment PR on subsequent attempts. Save its number as `pr`. The assignment PR can stay open.

```sh
upstream=AndrewHYi/seep
sha=$(git rev-parse HEAD)
gh pr checks "$pr" --repo "$upstream" --watch
gh pr view "$pr" --repo "$upstream" --json headRefOid,headRepositoryOwner,headRepository,statusCheckRollup
```

Wait until the upstream workflow has been scheduled, including any approval GitHub requires for first-time contributors. Verify the reported head SHA equals `$sha`. Find the successful job named `grade` in the upstream workflow. For a new submission verify its step `Verify nine candidate-authored browser tests` succeeded. Its details URL contains `/actions/runs/<run-id>/job/`. Save the run number as `run` and the actual head repository as `fork` in `owner/repository` form. If the head changed, or the job failed, was skipped, or is still pending, resolve that first. Continue only with a successful upstream grade for this SHA.

## Propose the demo

In a separate checkout, fork `AndrewHYi/nr-fargate-lb-sign-research`, start a branch from its current `main` and initialize its demo submodules with `git submodule update --init --recursive`. Reuse an existing submission branch and PR if updating your proposal. Choose an unused lowercase, hyphenated ID and a short display name. Carry `fork`, `sha`, `pr` and `run` from the grading step into this shell.

```sh
npm ci --prefix candidates --ignore-scripts
node scripts/candidate-submission.mjs add --id "$id" --label "$label" \
  --repository "$fork" --commit "$sha" --pull-request "$pr" --run-id "$run"
node scripts/candidate-submission.mjs verify
npm ci --prefix proof
node --test tests/candidate-site.mjs
node site/build.mjs "$(mktemp -d)"
```

For an update to an already accepted candidate, start a clean disposable branch from the current gallery main and keep the same ID. In that branch remove only `candidates/submissions/$id.json` and `candidates/submissions/$id.js`, rerun the add and verify commands with the newly graded commit and run, and review the diff. Commit only the changed registration files. A byte-identical rebuild can leave just the JSON metadata changed.

If the GitHub API needs authentication locally, supply `GH_TOKEN="$(gh auth token)"` to the registration or verification command. Keep credentials out of the manifest, diff and PR. Follow the verifier’s diagnostic if the upstream evidence is stale or the submitted revision differs.

Review and stage only `candidates/submissions/$id.json` and `candidates/submissions/$id.js`. Commit, push the demo branch to the contributor’s fork, and open a PR to the demo repository’s main branch. Include the assignment PR, exact commit and upstream Actions run. Watch the demo PR checks and return both PR links and their outcomes to the candidate.

A demo maintainer reviews and merges the gallery PR. After the main-branch Pages deployment succeeds, open the gallery, follow the candidate’s link and try the upload. Each published demo links back to its source, assignment PR and grade. [Candidate implementations](https://andrewyi.xyz/nr-fargate-lb-sign-research/candidates.html)
