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
node scripts/read-submission.mjs "$base" "$CANDIDATE_SHA"
