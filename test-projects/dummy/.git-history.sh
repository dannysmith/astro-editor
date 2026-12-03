# shellcheck shell=bash
# The git history of dummy's external copy, run by scripts/lib/git-history.sh
# (see it for the helpers). It leaves the copy:
#   - with commits by two authors over two months, including a rename
#   - one commit ahead of the remote (the keyboard shortcuts draft)
#   - behind it too: Sam pushed a change the copy hasn't pulled, so a push
#     from AE is rejected until it pulls
#   - with an uncommitted edit to "The tools I use"

notes=src/content/notes
articles=src/content/articles

# Hold back what later commits add
mv "$notes/links/2025-12-01-a-talk-worth-watching.mdx" "$TMPDIR/talk.mdx"
git add -A
git rm -q --cached "$articles/2025-10-02-what-maintaining-a-library-taught-me.mdx" \
  "$articles/2025-11-18-keyboard-shortcuts-worth-learning.md" \
  "$notes/2026-02-14-css-has-is-great.md"
commit_as me 60 "Set up the site with articles, notes and projects"

git add "$articles/2025-10-02-what-maintaining-a-library-taught-me.mdx"
commit_as sam 45 "Add Sam's guest post on saying no"

mv "$TMPDIR/talk.mdx" "$notes/links/2025-12-01-inventing-on-principle.mdx"
git add "$notes/links/2025-12-01-inventing-on-principle.mdx"
commit_as me 30 "Add a note on Inventing on Principle"

git mv "$notes/links/2025-12-01-inventing-on-principle.mdx" "$notes/links/2025-12-01-a-talk-worth-watching.mdx"
commit_as me 28 "Rename the Inventing on Principle note"

git add "$notes/2026-02-14-css-has-is-great.md"
commit_as me 10 "Add a note on :has()"
push

git add "$articles/2025-11-18-keyboard-shortcuts-worth-learning.md"
commit_as me 1 "Draft an article on keyboard shortcuts"

remote_commit 0 "Tag the defaults note with ux" \
  "sed -i '' 's/^tags: \[design\]$/tags: [design, ux]/' $notes/2025-01-20-defaults-matter.md"

cat >>"$articles/2025-02-14-the-tools-i-use.mdx" <<'EOF'

## What's next

I'm trying a new notes app this month. I'll report back.
EOF
