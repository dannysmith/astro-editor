#!/bin/bash
# Makes the git history of an external copy of a test project. Run by
# `bun run test-projects external <name>` (scripts/lib/test-projects.ts) inside the
# copy, with NAME, REMOTES and HISTORY_DATE set. It runs `git init`, then the
# project's own .git-history.sh if it has one, or else one initial commit,
# pushed. "Days ago" count back from HISTORY_DATE, not today, so a copy's
# commits have the same dates whenever it's made.
#
# A .git-history.sh is a bash script run in the copy with these helpers:
#
#   commit_as <me|sam> <days ago> <message>   commit what's staged; "me" is the
#                                             copy's git identity: the global one,
#                                             unless the history sets its own with
#                                             `git config user.name` first
#   push                                      push main, creating the bare remote
#                                             and setting the upstream the first time
#   remote_commit <days ago> <message> <shell command>
#                                             run the command in a throwaway clone,
#                                             commit everything as Sam and push it, so
#                                             this copy is behind the remote
#
# Setup commits are never signed and never run hooks, whatever the user's
# config says (GIT_CONFIG_PARAMETERS, set by the caller). macOS only (BSD date).
set -euo pipefail

: "${NAME:?}" "${REMOTES:?}" "${HISTORY_DATE:?}"

commit_as() { # commit_as <me|sam> <days ago> <message>
  local date
  date="$(date -j -v-"$2"d -f '%Y-%m-%dT%H:%M:%S' "$HISTORY_DATE" '+%Y-%m-%dT%H:%M:%S')"
  if [ "$1" = sam ]; then
    GIT_AUTHOR_NAME="Sam Okoro" GIT_AUTHOR_EMAIL="sam@example.com" \
      GIT_COMMITTER_NAME="Sam Okoro" GIT_COMMITTER_EMAIL="sam@example.com" \
      GIT_AUTHOR_DATE="$date" GIT_COMMITTER_DATE="$date" git commit -qm "$3"
  else
    GIT_AUTHOR_DATE="$date" GIT_COMMITTER_DATE="$date" git commit -qm "$3"
  fi
}

push() {
  if ! git remote get-url origin >/dev/null 2>&1; then
    git init -q --bare "$REMOTES/$NAME.git"
    git remote add origin "$REMOTES/$NAME.git"
    git push -q -u origin main
  else
    git push -q origin main
  fi
}

# Always Sam: the clone doesn't have the identity a history sets for "me"
remote_commit() { # remote_commit <days ago> <message> <shell command>
  local clone
  clone="$(mktemp -d)"
  git clone -q "$REMOTES/$NAME.git" "$clone"
  (
    cd "$clone"
    eval "$3"
    git add -A
    commit_as sam "$1" "$2"
    git push -q origin main
  )
  rm -rf "$clone"
}

git init -q
if [ -f "${HISTORY:-}" ]; then
  # shellcheck source=/dev/null
  source "$HISTORY"
else
  git add -A
  commit_as me 0 "Initial commit"
  push
fi
