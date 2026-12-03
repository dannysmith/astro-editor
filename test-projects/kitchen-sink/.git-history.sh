# shellcheck shell=bash
# The git history of kitchen-sink's external copy, run by scripts/lib/git-history.sh
# (see it for the helpers). It leaves the copy:
#   - with one commit, pushed
#   - with a pre-commit hook that strips trailing spaces from staged Markdown
#     and stages the result again, as a formatter would
#   - with a pre-push hook that refuses the push while `.block-push` exists
#   - with someone else's work under way: a staged edit to astro.config.mjs and
#     an unstaged edit to README.md, neither of them content

git add -A
commit_as me 30 "Set up the kitchen sink"
push

# Hooks in .git/hooks, and a local hooksPath so a global one doesn't hide them.
# Setup commits still skip them: the caller sets core.hooksPath for this script
git config core.hooksPath .git/hooks

cat >.git/hooks/pre-commit <<'EOF'
#!/bin/sh
# Strips trailing spaces and tabs from staged Markdown, then stages it again
git diff --cached --name-only --diff-filter=ACM -- '*.md' '*.mdx' | while read -r file; do
  sed -i '' -E 's/[ 	]+$//' "$file"
  git add "$file"
done
EOF

cat >.git/hooks/pre-push <<'EOF'
#!/bin/sh
# Refuses to push while .block-push exists, to try a failing hook
if [ -f .block-push ]; then
  echo "pre-push: .block-push exists, so this push is refused" >&2
  exit 1
fi
EOF
chmod +x .git/hooks/pre-commit .git/hooks/pre-push

sed -i '' "s#site: 'https://example.com'#site: 'https://kitchen-sink.example.com'#" astro.config.mjs
git add astro.config.mjs
cat >>README.md <<'EOF'

TODO: say which Astro version this was last checked against.
EOF
