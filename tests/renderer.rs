//! The renderer draws every recorded task tree byte for byte like the first renderer did.
use base64::Engine;
use sha2::{Digest, Sha256};

/// Compares embedded fonts with hashes of the original font bytes recorded by the fixtures.
fn font_digests(mut text: &str, fixture: bool) -> String {
    const URL: &str = "data:font/ttf;base64,";
    let mut drawing = String::new();
    while let Some((before, payload)) = text.split_once(URL) {
        let (encoded, after) = payload.split_once(')').expect("a complete CSS font URL");
        drawing.push_str(before);
        drawing.push_str(URL);
        match (fixture, encoded) {
            (true, "{{NotoSans-Regular.ttf}}") => drawing.push_str("89c3c497f618fdaa0b2d1e98fef93582f28c71debd2c4a8cdf41f190ced2909d"),
            (true, "{{NotoSans-Bold.ttf}}") => drawing.push_str("e83493c945848ecd4a9ad0f6d19164541a0d3e23a9c952304a00a46e00272ac5"),
            _ => {
                let font = base64::engine::general_purpose::STANDARD.decode(encoded).expect("base64 font bytes");
                drawing.push_str(&format!("{:x}", Sha256::digest(font)));
            }
        }
        drawing.push(')');
        text = after;
    }
    drawing.push_str(text);
    drawing
}

fn difference(name: &str, format: &str, actual: &str, expected: &str) -> Option<String> {
    if actual == expected { return None; }
    let offset = actual.bytes().zip(expected.bytes()).position(|(a, b)| a != b).unwrap_or(actual.len().min(expected.len()));
    let context = |text: &str| String::from_utf8_lossy(&text.as_bytes()[offset.saturating_sub(80)..(offset + 120).min(text.len())]).into_owned();
    Some(format!("{name} {format} differs at byte {offset} (lengths {} and {}):\n  rust:     {:?}\n  original: {:?}", actual.len(), expected.len(), context(actual), context(expected)))
}

#[test]
fn f4_f9_every_recorded_task_tree_renders_like_the_original_renderer() {
    let mut files = Vec::new();
    for directory in ["tests/fixtures/renderer", "artifacts/renderer-reference"] {
        let Ok(entries) = std::fs::read_dir(directory) else { continue };
        files.extend(entries.map(|entry| entry.expect("a readable fixture").path()).filter(|path| path.extension().is_some_and(|extension| extension == "json")));
    }
    files.sort();
    assert!(files.len() >= 19, "the renderer fixtures are missing: {files:?}");
    let mut failures = Vec::new();
    for file in &files {
        let record: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(file).expect("a readable fixture")).expect("a JSON fixture");
        let name = file.file_stem().and_then(|stem| stem.to_str()).unwrap_or_default();
        match todo::renderer::render(&record["input"]) {
            Ok(drawing) => {
                for (format, actual) in [("svg", &drawing.svg), ("html", &drawing.html)] {
                    let expected = record[format].as_str().expect("a recorded drawing");
                    failures.extend(difference(name, format, &font_digests(actual, false), &font_digests(expected, true)));
                }
            }
            Err(error) => failures.push(format!("{name} could not be drawn: {error}")),
        }
    }
    assert!(failures.is_empty(), "{} of {} drawings differ:\n{}", failures.len(), files.len() * 2, failures.join("\n"));
}

/// A chain of `depth` tasks, each the parent of the next, beside `leaves` leaves under the first task.
fn tasks(depth: usize, leaves: usize, today: &str) -> serde_json::Value {
    let mut tasks = Vec::new();
    for level in 0..depth {
        tasks.push(serde_json::json!({"id": format!("level-{level}"), "parent_id": if level == 0 { None } else { Some(format!("level-{}", level - 1)) },
            "reference": format!("level-{level}"), "title": format!("Level {level} with a longer title"), "description": "Chain", "status": "open",
            "priority": "M", "complexity": level % 10, "due_date": "2026-11-20", "order": tasks.len()}));
    }
    for leaf in 0..leaves {
        tasks.push(serde_json::json!({"id": format!("leaf-{leaf}"), "parent_id": "level-0", "reference": format!("leaf-{leaf}"),
            "title": format!("Leaf {leaf} has several words to wrap into lines"), "description": "Leaf", "status": "in_work",
            "priority": "H", "complexity": leaf % 10, "due_date": "2026-11-25", "order": tasks.len()}));
    }
    serde_json::json!({"tasks": tasks, "today": today, "worked": []})
}

/// Waits until `ready` holds; a loaded machine gets 60 seconds before the test fails.
async fn eventually(what: &str, ready: impl Fn() -> bool) {
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(60);
    while !ready() {
        assert!(std::time::Instant::now() < deadline, "{what} did not happen within 60 seconds");
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn f4_abandoned_requests_never_let_two_drawings_run_at_once() {
    let renderer = std::sync::Arc::new(todo::renderer::Renderer::new(std::time::Duration::from_secs(60)));
    let requests: Vec<_> = (1..=6).map(|day| {
        let (renderer, input) = (renderer.clone(), tasks(1, 400, &format!("2026-11-{day:02}")));
        tokio::spawn(async move { renderer.draw(&input).await })
    }).collect();
    eventually("the first drawing", || renderer.drawn() >= 1).await;
    for request in &requests { request.abort(); }
    renderer.draw(&tasks(1, 400, "2026-11-07")).await.expect("the last request is drawn");
    eventually("the end of every drawing", || renderer.active() == 0).await;
    assert_eq!(renderer.peak(), 1, "abandoned requests left drawings running beside new ones");
}

#[test]
fn f4_a_project_named_after_a_page_placeholder_keeps_its_name() {
    let mut input = tasks(1, 0, "2026-11-01");
    input["name"] = serde_json::json!("__INK__ __STATUS__");
    let drawing = todo::renderer::render(&input).expect("the project is drawn");
    assert!(drawing.html.contains("<title>__INK__ __STATUS__</title>"), "the page title lost the project name");
    assert!(drawing.html.contains("\\u003ch1\\u003e__INK__ __STATUS__\\u003c/h1\\u003e"), "the page heading lost the project name");
}

#[test]
fn f4_workflow_colours_other_than_rrggbb_are_refused() {
    let workflow = |status: &str, border: &str| serde_json::json!({"statuses": [{"id": "open", "label": "Open", "color": status, "marker": "⬜"}],
        "priorities": [{"code": "M", "label": "Medium", "border_width": 2.0}], "border_color": border});
    let mut input = tasks(1, 0, "2026-11-01");
    input["settings"] = workflow("#ffffff", "#bdb8ba");
    assert!(todo::renderer::render(&input).is_ok(), "a valid workflow is refused");
    for (status, border) in [("#ffffff\" onload=\"alert(1)", "#bdb8ba"), ("#ffffff", "#bdb8ba\" onload=\"alert(1)"), ("#fff", "#bdb8ba"), ("#gggggg", "#bdb8ba")] {
        input["settings"] = workflow(status, border);
        let error = todo::renderer::render(&input).err().unwrap_or_else(|| panic!("{status} {border} was drawn"));
        assert!(error.contains("#RRGGBB"), "{error}");
    }
}

#[test]
fn f4_a_drawing_beyond_its_time_limit_is_refused() {
    let started = std::time::Instant::now();
    let failure = todo::renderer::render_within(&tasks(1, 400, "2026-11-01"), Some(std::time::Duration::from_millis(1))).err();
    assert_eq!(failure, Some(todo::renderer::Failure::TimeLimit(0)));
    assert!(started.elapsed() < std::time::Duration::from_secs(5), "the limit stopped the drawing after {:?}", started.elapsed());
    let unlimited = todo::renderer::render_within(&tasks(1, 1, "2026-11-01"), Some(std::time::Duration::MAX)).err();
    assert!(matches!(unlimited, Some(todo::renderer::Failure::Internal(ref message)) if message.contains("beyond the system clock")), "a limit the clock cannot reach drew without a limit: {unlimited:?}");
}

#[test]
fn f4_trees_deeper_than_the_renderer_draws_are_refused_without_aborting() {
    let error = todo::renderer::render(&tasks(todo::renderer::MAX_DEPTH + 1, 0, "2026-11-01")).err().expect("the deep tree is refused");
    assert!(error.contains("nested deeper than"), "{error}");
    let deep = todo::renderer::render(&tasks(2000, 0, "2026-11-01"));
    assert!(deep.as_ref().map_or_else(|error| !error.contains("nested deeper"), |drawing| drawing.svg.contains("level-1999")), "{:?}", deep.err());
}

#[test]
fn f4_a_project_without_tasks_and_an_unknown_status_are_refused() {
    assert!(todo::renderer::render(&serde_json::json!({"tasks": [], "today": "2026-11-01"})).is_err());
    let unknown = serde_json::json!({"today": "2026-11-01", "tasks": [{"id": "a", "parent_id": null, "reference": "a", "title": "A", "description": "a",
        "status": "unknown", "priority": "M", "complexity": 1, "due_date": null, "order": 0}]});
    assert!(todo::renderer::render(&unknown).is_err());
}
