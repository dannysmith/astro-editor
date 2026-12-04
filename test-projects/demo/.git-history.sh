# shellcheck shell=bash disable=SC1111 # curly quotes in commit messages are meant
# The git history of demo's external copy, run by scripts/lib/git-history.sh
# (see it for the helpers). The website's Git screenshots use it. It leaves the copy:
#   - with its own identity (Alex Morgan), no signing and no hooks, which
#     Project Settings shows
#   - with five commits over two months, four pushed and one not
#   - with "A Weekend Guide to Lisbon" mid-edit: two photos newly in its body,
#     and a third that was added and then taken out again
#   - with an uncommitted edit to a note, and the Copyedit draft never committed

git config user.name "Alex Morgan"
git config user.email "alex@example.com"
git config commit.gpgsign false
git config core.hooksPath .git/hooks

articles=src/content/articles
images=src/assets/articles
lisbon="$articles/travel/weekend-in-lisbon.md"

# The Lisbon article is committed without its three photos (each an image line
# and the blank line after it)
cp "$lisbon" "$TMPDIR/lisbon.md"
sed -i '' '/2026-11-23-lisbon-/,+1d' "$lisbon"

git add -A -- . ":!$articles/travel" ":!$images/2025-09-18-*" ":!$images/2026-11-23-*" \
  ":!$articles/lifestyle/slow-mornings.md" ":!$articles/lifestyle/walking-to-work.md"
commit_as me 60 "Set up the site"

git add "$articles/lifestyle/slow-mornings.md"
commit_as me 24 "Add “The Art of Slow Mornings”"

git add "$articles/travel/scottish-highlands.mdx" "$images"/2025-09-18-*
commit_as me 12 "Add “A Long Weekend in the Scottish Highlands”"

git add "$lisbon"
commit_as me 5 "Add “A Weekend Guide to Lisbon”"
push

printf '\nThe kettle goes on before the phone comes out.\n' >>"$articles/lifestyle/slow-mornings.md"
git add "$articles/lifestyle/slow-mornings.md"
commit_as me 1 "Update “The Art of Slow Mornings”"

# Uncommitted: Lisbon with two new photos (the custard tarts were added and
# then taken out), and a line added to a note
cp "$TMPDIR/lisbon.md" "$lisbon"
sed -i '' '/2026-11-23-lisbon-custard-tarts/,+1d' "$lisbon"
printf '\nTry the V60 next.\n' >>src/content/notes/coffee-brewing-guide.md
