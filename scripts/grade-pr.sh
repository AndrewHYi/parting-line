#!/usr/bin/env bash
set -euo pipefail

# Checkout contains the upstream base, including this script and all tests.
[[ $CANDIDATE_SHA =~ ^[0-9a-f]{40}$ ]]
git fetch --no-tags origin "$CANDIDATE_SHA"
if [[ $(git rev-parse FETCH_HEAD) != "$CANDIDATE_SHA" ]]; then
  echo 'Git did not return the submitted commit.' >&2
  exit 1
fi
base=$(git merge-base HEAD "$CANDIDATE_SHA")
mapfile -d '' -t changed < <(git diff --name-only -z "$base" "$CANDIDATE_SHA")
if git diff --quiet "$base" "$CANDIDATE_SHA" -- src/index.ts; then
  echo 'kind=maintenance' >> "$GITHUB_OUTPUT"
  exit 0
fi
if [[ ${#changed[@]} != 1 || ${changed[0]} != src/index.ts ]]; then
  echo 'Submit your implementation in src/index.ts. The upstream grader supplies the rest of the project.' >&2
  exit 1
fi
if [[ $(git ls-tree "$CANDIDATE_SHA" -- src/index.ts | cut -f1 -d' ') != 100644 ]]; then
  echo 'src/index.ts must be a regular source file.' >&2
  exit 1
fi
git show "$CANDIDATE_SHA:src/index.ts" > src/index.ts
echo 'kind=submission' >> "$GITHUB_OUTPUT"
