//! Tests of reading content files and writing them back

use super::*;

#[test]
fn reads_an_mdx_file_s_frontmatter_imports_and_body() {
    let content = "---\ntitle: Test Post\n---\n\nimport React from 'react';\nimport { Callout } from '../components/Callout';\n\n# Test Post\n\n<Callout type=\"info\">\nA callout.\n</Callout>\n";

    let parsed = parse_frontmatter(content, true);
    assert_eq!(parsed.raw_frontmatter, "---\ntitle: Test Post\n---");
    assert_eq!(
        parsed.imports,
        "import React from 'react';\nimport { Callout } from '../components/Callout';"
    );
    assert_eq!(
        parsed.content,
        "# Test Post\n\n<Callout type=\"info\">\nA callout.\n</Callout>\n"
    );
}

#[test]
fn unreadable_frontmatter_keeps_its_text_and_the_body() {
    // Common typo: forget closing quote
    let content = "---\ntitle: \"Unclosed quote\ndescription: \"Valid\"\n---\n\nThe body.\n";

    let parsed = parse_frontmatter(content, true);
    assert!(parsed.frontmatter_error.is_some());
    assert!(parsed.frontmatter.is_empty());
    assert_eq!(
        parsed.raw_frontmatter,
        "---\ntitle: \"Unclosed quote\ndescription: \"Valid\"\n---"
    );
    assert_eq!(parsed.content, "The body.\n");
}

#[test]
fn frontmatter_errors_count_lines_from_the_top_of_the_file() {
    // An unclosed list on line 3
    let content = "---\ntitle: A title\ntags: [unclosed\n---\n\nBody.\n";

    let error = parse_frontmatter(content, true).frontmatter_error.unwrap();
    assert!(error.ends_with("at line 3, column 7"), "{error}");
}

#[test]
fn an_opening_fence_never_closed_is_no_frontmatter() {
    // As Astro reads it: more likely a thematic break than frontmatter
    let content = "---\ntitle: Test\n\nContent starts here\n";

    let parsed = parse_frontmatter(content, true);
    assert!(parsed.raw_frontmatter.is_empty());
    assert!(parsed.frontmatter_error.is_none());
    assert_eq!(parsed.content, content);
}

#[test]
fn finds_frontmatter_where_astro_does() {
    // A byte order mark, blank lines before the opening fence, and spaces
    // after either fence
    for content in [
        "\u{feff}---\ntitle: Test\n---\n\nBody\n",
        "\n\n---\ntitle: Test\n---\n\nBody\n",
        "--- \ntitle: Test\n---  \n\nBody\n",
    ] {
        let parsed = parse_frontmatter(content, true);
        assert_eq!(
            parsed.frontmatter.get("title").unwrap(),
            "Test",
            "{content:?}"
        );
        assert_eq!(parsed.content, "Body\n", "{content:?}");
        let saved = assemble(&parsed.raw_frontmatter, &parsed.imports, &parsed.content);
        assert_eq!(saved, content, "{content:?}");
    }

    // Text before the opening fence, an indented fence, or text after it
    for content in [
        "Intro\n---\ntitle: Test\n---\n",
        "  ---\ntitle: Test\n---\n",
        "---foo\ntitle: Test\n---\n",
    ] {
        assert!(
            parse_frontmatter(content, true).raw_frontmatter.is_empty(),
            "{content:?}"
        );
    }
}

#[test]
fn keeps_an_empty_frontmatter_block() {
    let content = "---\n---\n\nBody\n";

    let parsed = parse_frontmatter(content, true);
    assert_eq!(parsed.raw_frontmatter, "---\n---");
    assert!(parsed.frontmatter.is_empty());
    let saved = assemble(&parsed.raw_frontmatter, &parsed.imports, &parsed.content);
    assert_eq!(saved, content);
}

#[test]
fn reads_a_last_block_scalar_with_its_newline() {
    let content = "---\nbanner: |\n  Text\n---\n";

    assert_eq!(
        parse_frontmatter(content, true).frontmatter["banner"],
        "Text\n"
    );
}

/// Files are read with LF line endings, so a file with CRLFs, or a saved body
/// with them, is written back with LFs
#[test]
fn crlf_line_endings_read_and_save_as_lf() {
    for (file, body) in [
        (
            "---\r\ntitle: Test\r\ndescription: Windows\r\n---\r\n\r\nContent",
            "Content",
        ),
        // Mixed, as git's autocrlf can leave a file
        (
            "---\r\ntitle: Test\ndescription: Mixed\r\n---\n\nContent",
            "Content",
        ),
        (
            &assemble("---\ntitle: Test\n---", "", "\r\nOne\r\n\r\nTwo\r\n"),
            "\nOne\n\nTwo\n",
        ),
    ] {
        let parsed = parse_frontmatter(file, true);
        assert_eq!(parsed.frontmatter["title"], "Test", "{file:?}");
        assert_eq!(parsed.content, body, "{file:?}");
        let saved = assemble(&parsed.raw_frontmatter, &parsed.imports, &parsed.content);
        assert_eq!(saved, file.replace("\r\n", "\n"), "{file:?}");
    }
}

#[test]
fn listings_read_the_frontmatter_as_opening_the_file_does() {
    let cases = [
        "---\ntitle: Test\ndraft: true\n---\n\nContent",
        "---\r\ntitle: Test\r\n---\r\n\r\nContent",
        "---\r\ntitle: Test\ndescription: Mixed\r\n---\n",
        "---\n---\nContent",
        "---\n# Only a comment\n---\n",
        "---\ntitle: Test\n---\nimport A from './A.astro'\n\n<A />\n",
        "No frontmatter\n",
        "",
        "--- \ntitle: Trailing space\n---\n",
        "\u{feff}---\ntitle: After a byte order mark\n---\n",
        "\n---\ntitle: After a blank line\n---\n",
        "---\ntitle: Never closed\n",
    ];
    for content in cases {
        let opened = parse_frontmatter(content, true).frontmatter;
        assert_eq!(frontmatter_values(content).unwrap(), opened, "{content:?}");
    }

    // The file opens with its frontmatter unread; the listings skip it
    let invalid = "---\ntitle: [unclosed\n---\n";
    assert!(parse_frontmatter(invalid, true).frontmatter_error.is_some());
    assert!(frontmatter_values(invalid).is_err());
}

#[test]
fn keeps_a_blank_line_before_the_closing_fence() {
    let file = "---\ntitle: Test\n\n---\n\nHello world.\n";
    let parsed = parse_frontmatter(file, true);
    let saved = assemble(&parsed.raw_frontmatter, "", &parsed.content);
    assert_eq!(saved, file);
}

/// The body and import block read back from a saved file must be exactly what
/// was saved, or the file reloads into the editor, replacing its text and its
/// undo history. Tried for every body of up to three awkward lines, with each
/// ending, with and without frontmatter, in Markdown and in MDX with and
/// without imports
#[test]
fn saved_bodies_read_back_exactly() {
    const LINES: [&str; 8] = [
        "",
        "  ",
        "---",
        "import a from 'a'",
        "export const x = 1",
        "<Tag />",
        "Text",
        "  indented",
    ];
    let mut bodies = vec![vec![]];
    for _ in 0..3 {
        let longer: Vec<Vec<&str>> = bodies
            .iter()
            .filter(|body| body.len() == bodies.last().unwrap().len())
            .flat_map(|body| LINES.map(|line| [body.clone(), vec![line]].concat()))
            .collect();
        bodies.extend(longer);
    }

    let mut tried = 0;
    for block in ["", "---\ntitle: Test\n---"] {
        for (mdx, imports) in [
            (false, ""),
            (true, ""),
            (true, "import Foo from './foo'"),
            (true, "import A from 'a'\n\nexport const b = 1"),
        ] {
            for lines in &bodies {
                for ending in ["", "\n", "\n\n"] {
                    let body = lines.join("\n") + ending;
                    let first = lines.iter().find(|l| !l.trim().is_empty());
                    // As in MDX, an MDX body that starts with ESM is part of
                    // the import block, and without frontmatter or imports, a
                    // body that starts with a fence can be frontmatter
                    let esm =
                        first.is_some_and(|l| l.starts_with("import ") || l.starts_with("export "));
                    if mdx && esm || block.is_empty() && imports.is_empty() && first == Some(&"---")
                    {
                        continue;
                    }
                    let parsed = parse_frontmatter(&assemble(block, imports, &body), mdx);
                    let case = format!("{block:?} {imports:?} {body:?} mdx: {mdx}");
                    assert_eq!(parsed.raw_frontmatter, block, "{case}");
                    assert_eq!(parsed.imports, imports, "{case}");
                    assert_eq!(parsed.content, body, "{case}");
                    tried += 1;
                }
            }
        }
    }
    assert!(tried > 5000, "Only {tried} cases");
}
