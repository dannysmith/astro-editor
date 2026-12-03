//! Finds the `image()` and `reference()` helpers in a collection's schema source,
//! which `content_config` reads from the content config.
//!
//! When it exists and parses, the generated JSON schema is the source of truth for
//! fields (see `schema_merger.rs`), and this parser only adds what the JSON loses:
//! which fields are images, and which collection a reference points to. Without
//! it, `create_complete_schema` falls back to this parser's output alone, which
//! has only those fields. Either way, it doesn't parse Zod structure. It
//! regex-matches the helper calls, then walks back through the braces to build
//! each field's dotted path. A line-based structural parser broke on
//! ordinary multi-line formatting such as `z\n  .object({ ... })`, so keep it this
//! way rather than growing it into a Zod parser.
//!
//! See `docs/developer/schema-system.md`.

use regex::Regex;
use std::sync::OnceLock;

/// Finds the position of the matching closing brace for an opening brace
///
/// # Arguments
/// * `content` - The string to search
/// * `start_pos` - Position of the opening brace
/// * `open_char` - The opening character (e.g., '{', '[', '(')
/// * `close_char` - The closing character (e.g., '}', ']', ')')
///
/// # Returns
/// * `Ok(usize)` - Position of the matching closing brace (inclusive)
/// * `Err(String)` - Error if no matching brace found
///
/// # Limitations
/// This utility performs naive character counting and does NOT handle:
/// - Strings containing braces (e.g., `"{"` or `"}"`)
/// - Comments containing braces
/// - Template literals or other JavaScript string features
///
/// Comments are stripped before it runs, so only braces inside strings can confuse it.
fn find_matching_closing_brace(
    content: &str,
    start_pos: usize,
    open_char: char,
    close_char: char,
) -> Result<usize, String> {
    let mut brace_count = 0;

    for (i, ch) in content[start_pos..].char_indices() {
        match ch {
            c if c == open_char => brace_count += 1,
            c if c == close_char => {
                brace_count -= 1;
                if brace_count == 0 {
                    return Ok(start_pos + i + 1);
                }
            }
            _ => {}
        }
    }

    Err(format!(
        "Unclosed braces: expected closing '{close_char}' but reached end of content"
    ))
}

/// Helper type for pattern matching approach
#[derive(Debug, Clone, PartialEq)]
enum HelperType {
    Image,
    Reference,
}

/// Represents a match of an image() or reference() helper call
#[derive(Debug, Clone)]
struct HelperMatch {
    helper_type: HelperType,
    position: usize,
    collection_name: Option<String>,
}

/// The `image()` and `reference()` helpers in a collection's `schema` source (as
/// `content_config` returns it), as the Zod-side JSON `schema_merger` reads.
/// `None` when there are none.
pub fn extract_helpers(schema_source: &str) -> Option<String> {
    extract_schema_from_collection_block(&remove_comments(schema_source))
}

fn remove_comments(content: &str) -> String {
    // Skips comment markers inside strings, and handles escapes
    let mut result = String::new();
    let mut chars = content.chars().peekable();
    let mut in_string = false;
    let mut string_char = '"';
    let mut in_block_comment = false;
    let mut escape_next = false;

    while let Some(ch) = chars.next() {
        if escape_next {
            if !in_block_comment {
                result.push(ch);
            }
            escape_next = false;
            continue;
        }

        if in_string {
            if ch == '\\' {
                escape_next = true;
                result.push(ch);
            } else if ch == string_char {
                in_string = false;
                result.push(ch);
            } else {
                result.push(ch);
            }
            continue;
        }

        if in_block_comment {
            if ch == '*' && chars.peek() == Some(&'/') {
                chars.next(); // consume '/'
                in_block_comment = false;
            }
            continue;
        }

        match ch {
            '"' | '\'' => {
                in_string = true;
                string_char = ch;
                result.push(ch);
            }
            '/' => {
                if chars.peek() == Some(&'/') {
                    // Line comment - skip to end of line
                    chars.next(); // consume second '/'
                    for next_ch in chars.by_ref() {
                        if next_ch == '\n' {
                            result.push(next_ch);
                            break;
                        }
                    }
                } else if chars.peek() == Some(&'*') {
                    // Block comment start
                    chars.next(); // consume '*'
                    in_block_comment = true;
                } else {
                    result.push(ch);
                }
            }
            _ => result.push(ch),
        }
    }

    result
}

fn extract_schema_from_collection_block(collection_block: &str) -> Option<String> {
    // Look for z.object({ ... }) within the collection block, which Prettier
    // splits after `z` when the schema is chained (`z.object({ ... }).strict()`)
    static SCHEMA_START: OnceLock<Regex> = OnceLock::new();
    let schema_start =
        SCHEMA_START.get_or_init(|| Regex::new(r"z\s*\.\s*object\s*\(\s*\{").unwrap());

    if let Some(start_match) = schema_start.find(collection_block) {
        // Find the matching closing brace for the object
        let start = start_match.end() - 1; // Position of the opening brace

        if let Ok(end) = find_matching_closing_brace(collection_block, start, '{', '}') {
            let schema_text = &collection_block[start + 1..end - 1].trim(); // +1 to skip opening brace, -1 to skip closing brace
            return parse_schema_fields(schema_text);
        }
    }

    None
}

fn parse_schema_fields(schema_text: &str) -> Option<String> {
    extract_zod_special_fields(schema_text)
}

/// Find all image() and reference() helper calls in schema text
/// Returns positions and metadata for each helper found
fn find_helper_calls(schema_text: &str) -> Vec<HelperMatch> {
    let mut matches = Vec::new();

    // Find image() calls
    static IMAGE: OnceLock<Regex> = OnceLock::new();
    let image = IMAGE.get_or_init(|| Regex::new(r"image\s*\(\s*\)").unwrap());
    for image_match in image.find_iter(schema_text) {
        matches.push(HelperMatch {
            helper_type: HelperType::Image,
            position: image_match.start(),
            collection_name: None,
        });
    }

    // Find reference() calls
    static REFERENCE: OnceLock<Regex> = OnceLock::new();
    let reference =
        REFERENCE.get_or_init(|| Regex::new(r#"reference\s*\(\s*['"]([^'"]+)['"]\s*\)"#).unwrap());
    for reference_match in reference.captures_iter(schema_text) {
        let position = reference_match.get(0).unwrap().start();
        let collection_name = reference_match.get(1).unwrap().as_str().to_string();

        matches.push(HelperMatch {
            helper_type: HelperType::Reference,
            position,
            collection_name: Some(collection_name),
        });
    }

    matches
}

/// Whether a byte can be part of an identifier. Bytes of non-ASCII characters
/// count, so a non-ASCII identifier is kept whole.
fn is_identifier_byte(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'$' || !byte.is_ascii()
}

/// Find the field name by scanning backwards from a position to the nearest ':'
/// Returns the field name (identifier before the colon)
///
/// Positions are byte offsets, as the regexes in `find_helper_calls` give them.
/// Everything this looks for is ASCII, so scanning bytes is safe with any text.
fn find_field_name_backwards(schema_text: &str, start_pos: usize) -> Option<String> {
    let bytes = schema_text.as_bytes();
    let mut pos = start_pos;

    // Scan backwards to find ':'
    while pos > 0 {
        if bytes[pos] == b':' {
            // Found colon, now scan backwards to find the field name
            let mut field_end = pos;
            while field_end > 0 && bytes[field_end - 1].is_ascii_whitespace() {
                field_end -= 1;
            }

            let mut field_start = field_end;
            while field_start > 0 && is_identifier_byte(bytes[field_start - 1]) {
                field_start -= 1;
            }

            if field_start < field_end {
                return Some(schema_text[field_start..field_end].to_string());
            }
        }
        pos -= 1;
    }

    None
}

/// Check if a helper is inside a z.array() call
/// Returns true if z.array( appears between the last ':' and the helper position
fn is_inside_array(schema_text: &str, helper_position: usize) -> bool {
    // Scan backwards from helper position to find the last ':'
    let bytes = schema_text.as_bytes();
    let mut pos = helper_position;

    while pos > 0 {
        if bytes[pos] == b':' {
            // Found the field colon, now check if z.array( appears between : and helper
            let between = &schema_text[pos..helper_position];
            return between.contains("z.array(");
        }
        pos -= 1;
    }

    false
}

/// Find the field name at the current position by scanning backwards
///
/// Returns the field name if found, or None if no field name exists at this position
fn find_immediate_field_name(schema_text: &str, position: usize) -> Option<String> {
    find_field_name_backwards(schema_text, position)
}

/// Build the parent path by traversing up through nested braces
///
/// Returns a vector of parent field names (in reverse order - innermost to outermost)
fn build_parent_path(schema_text: &str, start_position: usize) -> Vec<String> {
    let bytes = schema_text.as_bytes();
    let mut path_components = Vec::new();
    let mut brace_level = 0;
    let mut current_pos = start_position;

    while current_pos > 0 {
        current_pos -= 1;

        match bytes[current_pos] {
            b'}' => {
                brace_level += 1;
            }
            b'{' => {
                brace_level -= 1;

                // When we exit to a parent level (brace_level becomes negative)
                if brace_level < 0 {
                    // Look for a parent field name before this '{'
                    if let Some(parent_field) = find_field_name_backwards(schema_text, current_pos)
                    {
                        // Make sure we haven't already added this field (avoid duplicates)
                        if path_components.last() != Some(&parent_field) {
                            path_components.push(parent_field);
                        }
                        // Reset brace level for the next parent
                        brace_level = 0;
                    } else {
                        // No parent field found, we've reached the top level
                        break;
                    }
                }
            }
            _ => {}
        }
    }

    path_components
}

/// Trace backwards from helper position to build dotted field path
///
/// Examples:
/// - Top-level: "heroImage: image()" → "heroImage"
/// - Nested: "coverImage: z.object({ image: image() })" → "coverImage.image"
/// - Deep: "meta: { author: { avatar: image() } }" → "meta.author.avatar"
fn resolve_field_path(schema_text: &str, helper_position: usize) -> Result<String, String> {
    // First, find the immediate field name for this helper
    if let Some(field_name) = find_immediate_field_name(schema_text, helper_position) {
        let mut path_components = vec![field_name];

        // Now trace backwards through brace levels to find parent fields
        let parent_fields = build_parent_path(schema_text, helper_position);
        path_components.extend(parent_fields);

        // Reverse to get the path from outermost to innermost
        path_components.reverse();
        let path = path_components.join(".");
        Ok(path)
    } else {
        Err(format!(
            "Could not find field name for helper at position {helper_position}"
        ))
    }
}

/// Extract special fields (image and reference helpers) using pattern matching
///
/// Returns the JSON that `extract_zod_enhancements`
/// and `parse_zod_schema` in `schema_merger.rs` read.
fn extract_zod_special_fields(schema_text: &str) -> Option<String> {
    // 1. Find all helper calls
    let helpers = find_helper_calls(schema_text);

    if helpers.is_empty() {
        return None;
    }

    // 2. Resolve field path for each helper
    let mut fields_json = Vec::new();

    for helper in helpers {
        match resolve_field_path(schema_text, helper.position) {
            Ok(field_path) => {
                // Check if this helper is inside an array
                let in_array = is_inside_array(schema_text, helper.position);

                // Create field JSON based on helper type and array context
                let field_json = if in_array {
                    // Array field
                    match helper.helper_type {
                        HelperType::Image => {
                            serde_json::json!({
                                "name": field_path,
                                "type": "Array",
                                "arrayType": "Image",
                                "optional": true,
                                "default": null,
                                "constraints": {}
                            })
                        }
                        HelperType::Reference => {
                            serde_json::json!({
                                "name": field_path,
                                "type": "Array",
                                "arrayType": "Reference",
                                "arrayReferenceCollection": helper.collection_name.unwrap_or_default(),
                                "optional": true,
                                "default": null,
                                "constraints": {}
                            })
                        }
                    }
                } else {
                    // Non-array field
                    match helper.helper_type {
                        HelperType::Image => {
                            serde_json::json!({
                                "name": field_path,
                                "type": "Image",
                                "optional": true,
                                "default": null,
                                "constraints": {}
                            })
                        }
                        HelperType::Reference => {
                            serde_json::json!({
                                "name": field_path,
                                "type": "Reference",
                                "referencedCollection": helper.collection_name.unwrap_or_default(),
                                "optional": true,
                                "default": null,
                                "constraints": {}
                            })
                        }
                    }
                };

                fields_json.push(field_json);
            }
            Err(_) => {
                // Skip this field - it will be treated as whatever JSON schema says
            }
        }
    }

    // 3. Serialize to the JSON schema_merger reads
    if !fields_json.is_empty() {
        let schema_json = serde_json::json!({
            "type": "zod",
            "fields": fields_json
        });

        return Some(schema_json.to_string());
    }

    None
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The fields `extract_helpers` finds in a schema source, one line each:
    /// `name: type`, then ` of <item type>` and ` → <collection>` if it has them
    fn helpers(schema_source: &str) -> Vec<String> {
        let Some(json) = extract_helpers(schema_source) else {
            return Vec::new();
        };
        let json: serde_json::Value = serde_json::from_str(&json).unwrap();
        json["fields"]
            .as_array()
            .unwrap()
            .iter()
            .map(|field| {
                let text = |key: &str| field[key].as_str().map(str::to_string);
                let mut line = format!("{}: {}", text("name").unwrap(), text("type").unwrap());
                if let Some(item_type) = text("arrayType") {
                    line.push_str(&format!(" of {item_type}"));
                }
                if let Some(collection) =
                    text("referencedCollection").or_else(|| text("arrayReferenceCollection"))
                {
                    line.push_str(&format!(" → {collection}"));
                }
                line
            })
            .collect()
    }

    #[test]
    fn finds_image_and_reference_fields() {
        let cases: &[(&str, &[&str])] = &[
            (
                r#"({ image }) => z.object({
                    hero: image(),
                    title: z.string(),
                })"#,
                &["hero: Image"],
            ),
            (
                r#"({ image }) => z.object({
                    coverImage: z.object({
                        image: image().optional(),
                        alt: z.string(),
                    }),
                })"#,
                &["coverImage.image: Image"],
            ),
            (
                r#"({ image }) => z.object({
                    metadata: z.object({
                        author: z.object({
                            avatar: image(),
                        }),
                    }),
                })"#,
                &["metadata.author.avatar: Image"],
            ),
            // Formatted the way Prettier breaks a long chain
            (
                r#"({ image }) => z.object({
                    coverImage: z
                        .object({
                            image: image().optional(),
                            alt: z.string().optional(),
                        })
                        .optional(),
                })"#,
                &["coverImage.image: Image"],
            ),
            // A chained schema, which Prettier splits after `z`
            (
                r#"({ image }) =>
                    z
                        .object({
                            hero: image(),
                        })
                        .strict()"#,
                &["hero: Image"],
            ),
            (
                "z.object({ gallery: z.array(image()) })",
                &["gallery: Array of Image"],
            ),
            (
                r#"({ reference }) => z.object({
                    author: reference('authors'),
                    relatedArticles: z.array(reference("articles")),
                })"#,
                &[
                    "author: Reference → authors",
                    "relatedArticles: Array of Reference → articles",
                ],
            ),
            // Images come first, then references, whatever order the source has
            (
                r#"({ image, reference }) => z.object({
                    hero: image(),
                    author: reference('authors'),
                    coverImage: z.object({
                        image: image(),
                        alt: z.string(),
                    }),
                })"#,
                &[
                    "hero: Image",
                    "coverImage.image: Image",
                    "author: Reference → authors",
                ],
            ),
            (
                r#"({ image }) => z.object({
                    // Profile image
                    avatar: image().optional(),
                    /* Cover image */
                    cover: z.object({
                        image: image(), // The actual image
                    }),
                })"#,
                &["avatar: Image", "cover.image: Image"],
            ),
            ("z.object({ title: z.string() })", &[]),
            // A schema imported from another file is just its name
            ("docsSchema", &[]),
        ];
        for (source, expected) in cases {
            assert_eq!(helpers(source), *expected, "{source}");
        }
    }

    #[test]
    fn describes_each_helper_as_schema_merger_reads_it() {
        let json = extract_helpers(
            r#"({ image, reference }) => z.object({
                hero: image(),
                gallery: z.array(image()),
                author: reference('authors'),
                related: z.array(reference('posts')),
            })"#,
        )
        .unwrap();
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(&json).unwrap(),
            serde_json::json!({
                "type": "zod",
                "fields": [
                    {
                        "name": "hero", "type": "Image",
                        "optional": true, "default": null, "constraints": {}
                    },
                    {
                        "name": "gallery", "type": "Array", "arrayType": "Image",
                        "optional": true, "default": null, "constraints": {}
                    },
                    {
                        "name": "author", "type": "Reference", "referencedCollection": "authors",
                        "optional": true, "default": null, "constraints": {}
                    },
                    {
                        "name": "related", "type": "Array", "arrayType": "Reference",
                        "arrayReferenceCollection": "posts",
                        "optional": true, "default": null, "constraints": {}
                    },
                ]
            })
        );
    }

    #[test]
    fn finds_helpers_after_non_ascii_text() {
        let source = r#"({ image }) => z.object({
            title: z.string().describe('日本語のタイトル — ブログ記事の見出しです'),
            meta: z.object({ hero: image() }),
            author: reference('authors'),
        })"#;
        assert_eq!(
            helpers(source),
            ["meta.hero: Image", "author: Reference → authors"]
        );
    }

    #[test]
    fn strips_comments_but_not_comment_markers_in_strings() {
        let source = [
            "z.object({",
            "  // Line comment",
            "  title: z.string(), // End-of-line comment",
            "  /* Block comment",
            "     // with a line comment inside */",
            "  description: z.string().optional(), /* inline block */",
            r#"  pattern: z.string().default("/* not a comment */"),"#,
            "  glob: z.string().default('// nor this'),",
            r#"  quoted: z.string().default("an \" escaped quote // still a string"),"#,
            "})",
        ]
        .join("\n");
        let expected = [
            "z.object({",
            "  ",
            "  title: z.string(), ",
            "  ",
            "  description: z.string().optional(), ",
            r#"  pattern: z.string().default("/* not a comment */"),"#,
            "  glob: z.string().default('// nor this'),",
            r#"  quoted: z.string().default("an \" escaped quote // still a string"),"#,
            "})",
        ]
        .join("\n");
        assert_eq!(remove_comments(&source), expected);
    }
}
