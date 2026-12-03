use serde::Deserialize;

#[derive(Deserialize)]
struct GitHubRelease {
    tag_name: String,
    body: Option<String>,
    draft: bool,
    prerelease: bool,
}

/// (major, minor, patch, is_release). A test build like `1.0.21-test.1` has
/// `is_release` false, so it sorts below the `1.0.21` release it leads up to.
type Version = (u64, u64, u64, bool);

/// Parse a version string like "1.0.8", "v1.0.8" or "1.0.21-test.1"
fn parse_version(version: &str) -> Option<Version> {
    let v = version.strip_prefix('v').unwrap_or(version);
    let (numbers, suffix) = match v.split_once('-') {
        Some((numbers, suffix)) => (numbers, Some(suffix)),
        None => (v, None),
    };
    let parts: Vec<&str> = numbers.split('.').collect();
    if parts.len() != 3 {
        return None;
    }
    Some((
        parts[0].parse().ok()?,
        parts[1].parse().ok()?,
        parts[2].parse().ok()?,
        suffix.is_none(),
    ))
}

/// Filter and combine release notes from a list of GitHub releases.
/// Returns bodies for versions between current (exclusive) and new (inclusive),
/// sorted reverse chronologically and joined with horizontal rules.
fn filter_and_combine_releases(
    releases: Vec<GitHubRelease>,
    current: Version,
    new: Version,
) -> String {
    let mut relevant: Vec<_> = releases
        .into_iter()
        .filter(|r| !r.draft && !r.prerelease)
        .filter_map(|r| {
            let v = parse_version(&r.tag_name)?;
            // Include versions: current < v <= new
            if v > current && v <= new {
                let body = r.body.unwrap_or_default();
                if body.trim().is_empty() {
                    return None;
                }
                Some((v, body))
            } else {
                None
            }
        })
        .collect();

    // Sort reverse chronologically (newest first)
    relevant.sort_by_key(|b| std::cmp::Reverse(b.0));

    relevant
        .into_iter()
        .map(|(_, body)| body)
        .collect::<Vec<_>>()
        .join("\n\n---\n\n")
}

/// Fetch release notes from GitHub Releases API for all versions between
/// current_version (exclusive) and new_version (inclusive).
/// Returns combined markdown bodies in reverse chronological order.
#[tauri::command]
#[specta::specta]
pub async fn fetch_release_notes(
    current_version: String,
    new_version: String,
) -> Result<String, String> {
    let current = parse_version(&current_version)
        .ok_or_else(|| format!("Invalid current version: {current_version}"))?;
    let new =
        parse_version(&new_version).ok_or_else(|| format!("Invalid new version: {new_version}"))?;

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(5))
        .user_agent("astro-editor")
        .build()
        .map_err(|e| format!("Failed to create HTTP client: {e}"))?;

    let releases: Vec<GitHubRelease> = client
        .get("https://api.github.com/repos/dannysmith/astro-editor/releases?per_page=100")
        .send()
        .await
        .map_err(|e| format!("Failed to fetch releases: {e}"))?
        .json()
        .await
        .map_err(|e| format!("Failed to parse releases: {e}"))?;

    Ok(filter_and_combine_releases(releases, current, new))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_versions() {
        let cases = [
            ("1.0.8", Some((1, 0, 8, true))),
            ("v1.0.8", Some((1, 0, 8, true))),
            ("10.20.300", Some((10, 20, 300, true))),
            ("0.0.0", Some((0, 0, 0, true))),
            ("1.0.21-test.1", Some((1, 0, 21, false))),
            ("", None),
            ("v", None),
            ("1.0", None),
            ("1.0.0.0", None),
            ("1.0.beta", None),
        ];
        for (input, expected) in cases {
            assert_eq!(parse_version(input), expected, "{input:?}");
        }
    }

    #[test]
    fn a_test_build_sorts_between_releases() {
        assert!(parse_version("1.0.21-test.1") < parse_version("1.0.21"));
        assert!(parse_version("1.0.21-test.1") > parse_version("1.0.20"));
    }

    fn release(tag: &str, body: Option<&str>) -> GitHubRelease {
        GitHubRelease {
            tag_name: tag.to_string(),
            body: body.map(String::from),
            draft: false,
            prerelease: false,
        }
    }

    #[test]
    fn combines_notes_after_the_current_version_up_to_the_new_one_newest_first() {
        let releases = vec![
            release("v1.0.6", Some("Notes 1.0.6")),
            release("v1.0.4", Some("Notes 1.0.4")),
            release("v1.0.5", Some("Notes 1.0.5")),
            release("v1.1.0", Some("Notes 1.1.0")),
            release("v1.1.1", Some("Notes 1.1.1")),
            release("v1.0.8", Some("Notes 1.0.8")),
            release("v1.0.7", None),
            release("v1.0.9", Some("  \n  ")),
            release("nightly", Some("Nightly notes")),
            GitHubRelease {
                draft: true,
                ..release("v1.0.10", Some("Draft notes"))
            },
            GitHubRelease {
                prerelease: true,
                ..release("v1.0.11", Some("Prerelease notes"))
            },
        ];
        assert_eq!(
            filter_and_combine_releases(releases, (1, 0, 5, true), (1, 1, 0, true)),
            "Notes 1.1.0\n\n---\n\nNotes 1.0.8\n\n---\n\nNotes 1.0.6"
        );
        assert_eq!(
            filter_and_combine_releases(vec![], (1, 0, 5, true), (1, 1, 0, true)),
            ""
        );
    }

    #[test]
    fn notes_from_a_test_build_include_its_release() {
        let releases = vec![
            release("v1.0.20", Some("Notes 1.0.20")),
            release("v1.0.21", Some("Notes 1.0.21")),
            release("v1.1.0", Some("Notes 1.1.0")),
        ];
        let current = parse_version("1.0.21-test.1").unwrap();
        let result = filter_and_combine_releases(releases, current, (1, 1, 0, true));
        assert_eq!(result, "Notes 1.1.0\n\n---\n\nNotes 1.0.21");
    }
}
