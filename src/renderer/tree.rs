//! The task tree as nested bubbles: circle packing, label planning, SVG and the self-contained HTML page.
//!
//! The circle packing and enclosure follow d3-hierarchy, Copyright 2010-2021 Mike Bostock, under the ISC license:
//! permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is
//! granted, provided that the copyright notice and this permission notice appear in all copies.
//! The complete notice is `licenses/d3-hierarchy-ISC.txt`.
use std::collections::HashMap;
use std::f64::consts::{PI, TAU};
use std::fmt::Write;

use base64::Engine;
use serde::Deserialize;

use super::musl::pow;
use super::exact::{self, Date, Json, escape, fixed};
use super::text;

const INK: &str = "#121212";
const GREY: &str = "#BDB7BA";
const SURFACE: &str = "#F0EDEE";
const QUIET: &str = "#6E686B";
const BLUE: &str = "#2F6FD0";
const ORANGE: &str = "#E8892B";
const LINE_HEIGHT: f64 = 1.15;
const MIN_FONT: f64 = 7.5;
const LABEL_CLEARANCE: f64 = 0.16;
const FIT_TOLERANCE: f64 = 0.000001;
const DUE_LEAST: i64 = 7;
const DUE_MOST: i64 = 61;
const DUE_LIGHT: [i64; 3] = [0xF9, 0xD6, 0xD4];
const DUE_DARK: [i64; 3] = [0x7A, 0x10, 0x10];
const DUE_CLOSED: [&str; 3] = ["✅", "❌", "🔀"];
const PLOT: i64 = 1900;
const SIDE: i64 = 300;
const MARGIN: i64 = 30;
const HEAD: i64 = 20;
const PAGE: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/renderer/page.html"));
pub const MODULE: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/renderer/task-tree-element.js"));

type Result<T> = std::result::Result<T, Failure>;

/// Deepest hierarchy the renderer draws; its recursion fits the drawing thread's stack.
pub const MAX_DEPTH: usize = 10000;

/// Why a tree was not drawn.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Failure {
    /// The drawing took longer than its limit, in seconds.
    TimeLimit(u64),
    /// The tasks or the workflow cannot be drawn as given.
    Invalid(String),
    /// The renderer failed on tasks it should draw.
    Internal(String),
}

impl std::fmt::Display for Failure {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Failure::TimeLimit(seconds) => write!(formatter, "Drawing the task tree took longer than {seconds} seconds."),
            Failure::Invalid(message) | Failure::Internal(message) => formatter.write_str(message),
        }
    }
}

fn internal(message: &str) -> Failure { Failure::Internal(message.into()) }

impl From<String> for Failure { fn from(message: String) -> Failure { Failure::Invalid(message) } }
impl From<&str> for Failure { fn from(message: &str) -> Failure { Failure::Invalid(message.into()) } }

/// The time limit of one drawing.
#[derive(Clone, Copy)]
struct Clock(Option<(std::time::Instant, u64)>);

impl Clock {
    fn check(&self) -> Result<()> {
        match self.0 {
            Some((deadline, seconds)) if std::time::Instant::now() > deadline => Err(Failure::TimeLimit(seconds)),
            _ => Ok(()),
        }
    }
}

/// One stored task, as the service passes it.
#[derive(Deserialize)]
struct Task {
    id: String,
    parent_id: Option<String>,
    title: String,
    description: String,
    status: String,
    priority: String,
    complexity: i64,
    due_date: Option<String>,
    reference: String,
    #[serde(default)]
    next_week: Option<bool>,
    order: i64,
}

/// The status, border and week styles: the original defaults, or the application's persisted workflow.
struct Theme {
    workflow: Option<Json>,
    /// marker, label, fill, ink
    status: Vec<(String, String, String, String)>,
    border: Vec<(String, Json)>,
    branch: String,
    week: Vec<(String, String, String)>,
    due_legend: Vec<(String, String)>,
}

impl Theme {
    fn original() -> Theme {
        let status = [("⬜", "open", "#FFFFFF", INK), ("📄", "planned", "#CFC8CB", INK), ("⏳", "in work", "#CDE8C9", INK),
                      ("🔀", "merged, not in production", "#7DBF74", INK), ("✅", "done", "#2F7A33", "#FFFFFF"),
                      ("⏸", "waiting for others", "#F6D9A6", INK), ("❌", "dropped", "#D9534F", "#FFFFFF")];
        Theme {
            workflow: None,
            status: status.iter().map(|(marker, label, fill, ink)| (marker.to_string(), label.to_string(), fill.to_string(), ink.to_string())).collect(),
            border: [("H", 4.0), ("M", 2.2), ("L", 1.0), ("", 0.0)].iter().map(|(code, width)| (code.to_string(), Json::Float(*width))).collect(),
            branch: "#A79FA3".into(),
            week: [("this", "worked on this week", BLUE), ("next", "planned next week", ORANGE), ("both", "this week and next week", BLUE), ("", "neither", GREY)]
                .iter().map(|(key, name, colour)| (key.to_string(), name.to_string(), colour.to_string())).collect(),
            due_legend: [("due date approaching", "#F9D6D4"), ("due date close", "#BA7372"), ("due or overdue", "#7A1010")]
                .iter().map(|(name, colour)| (name.to_string(), colour.to_string())).collect(),
        }
    }

    fn configure(workflow: Json) -> Result<Theme> {
        let mut status: Vec<(String, String, String, String)> = Vec::new();
        for entry in list(&workflow, "statuses")? {
            let (marker, label, colour) = (string(entry, "marker")?, string(entry, "label")?, colour(entry, "color")?);
            let value = (marker.clone(), label, colour.clone(), ink(&colour)?);
            match status.iter_mut().find(|existing| existing.0 == marker) {
                Some(existing) => *existing = value,
                None => status.push(value),
            }
        }
        let mut border = vec![(String::new(), Json::Int(0))];
        for entry in list(&workflow, "priorities")? {
            let code = string(entry, "code")?;
            let width = entry.get("border_width").cloned().ok_or("A priority has no border width.")?;
            match border.iter_mut().find(|existing| existing.0 == code) {
                Some(existing) => existing.1 = width,
                None => border.push((code, width)),
            }
        }
        let branch = colour(&workflow, "border_color")?;
        Ok(Theme { week: vec![(String::new(), String::new(), branch.clone())], branch, status, border, due_legend: Vec::new(), workflow: Some(workflow) })
    }

    fn status(&self, marker: &str) -> Result<&(String, String, String, String)> {
        self.status.iter().find(|entry| entry.0 == marker).ok_or_else(|| format!("No style for the status marker {marker}.").into())
    }

    fn border(&self, priority: &str) -> Result<&Json> {
        self.border.iter().find(|entry| entry.0 == priority).map(|entry| &entry.1).ok_or_else(|| format!("No border for the priority {priority}.").into())
    }

    fn week(&self, week: &str) -> Result<&(String, String, String)> {
        self.week.iter().find(|entry| entry.0 == week).ok_or_else(|| format!("No week marker {week}.").into())
    }
}

fn list<'a>(value: &'a Json, key: &str) -> Result<&'a [Json]> {
    match value.get(key) { Some(Json::List(items)) => Ok(items), _ => Err(format!("The workflow has no {key} list.").into()) }
}

/// A `#RRGGBB` colour of the workflow; it enters SVG attributes and styles as written.
fn colour(value: &Json, key: &str) -> Result<String> {
    let text = string(value, key)?;
    if text.len() == 7 && text.starts_with('#') && text[1..].bytes().all(|byte| byte.is_ascii_hexdigit()) { Ok(text) } else { Err(format!("The workflow {key} {text:?} is no #RRGGBB colour.").into()) }
}

fn string(value: &Json, key: &str) -> Result<String> {
    match value.get(key) { Some(Json::Str(text)) => Ok(text.clone()), _ => Err(format!("The workflow entry has no {key} text.").into()) }
}

/// The ink that reads on a configured status colour.
fn ink(colour: &str) -> Result<String> {
    let channel = |index: usize| -> Result<f64> {
        let part = colour.get(index..index + 2).ok_or_else(|| format!("The colour {colour} is no hexadecimal colour."))?;
        Ok(f64::from(u8::from_str_radix(part, 16).map_err(|_| format!("The colour {colour} is no hexadecimal colour."))?) / 255.0)
    };
    let mut products = Vec::new();
    for (index, weight) in [(1, 0.2126), (3, 0.7152), (5, 0.0722)] {
        let value = channel(index)?;
        let linear = if value <= 0.04045 { value / 12.92 } else { pow((value + 0.055) / 1.055, 2.4) };
        products.push(linear * weight);
    }
    Ok(if exact::sum(&products) > 0.179 { "#111111".into() } else { "#ffffff".into() })
}

#[derive(Clone)]
enum Label {
    Lines { size: f64, weight: i64, lines: Vec<(String, f64)> },
    Arc { size: f64, radius: f64, start: f64, start_integer: bool, end: f64, text: String },
}

impl Label {
    fn size(&self) -> f64 { match self { Label::Lines { size, .. } | Label::Arc { size, .. } => *size } }
    fn weight(&self) -> i64 { match self { Label::Lines { weight, .. } => *weight, Label::Arc { .. } => 600 } }

    fn to_py(&self) -> Json {
        match self {
            Label::Lines { size, weight, lines } => Json::Dict(vec![
                ("kind".into(), Json::str("lines")), ("size".into(), Json::Float(*size)), ("weight".into(), Json::Int((*weight).into())),
                ("lines".into(), Json::List(lines.iter().map(|(text, middle)| Json::Dict(vec![("text".into(), Json::str(text)), ("middle".into(), Json::Float(*middle))])).collect())),
            ]),
            Label::Arc { size, radius, start, start_integer, end, text } => Json::Dict(vec![
                ("kind".into(), Json::str("arc")), ("size".into(), Json::Float(*size)), ("weight".into(), Json::Int(600)),
                ("radius".into(), Json::Float(*radius)), ("start".into(), if *start_integer { Json::Int(0) } else { Json::Float(*start) }),
                ("end".into(), Json::Float(*end)), ("text".into(), Json::str(text)),
            ]),
        }
    }
}

struct Node {
    status: String,
    priority: String,
    complexity: i64,
    due: Option<Date>,
    title: String,
    description: String,
    id: String,
    week: String,
    children: Vec<usize>,
    root: bool,
    due_fill: Option<String>,
    due_ink: Option<String>,
    r: f64,
    dx: f64,
    dy: f64,
    cx: f64,
    cy: f64,
    big_r: f64,
    parent: Option<usize>,
    index: usize,
    label: Option<Label>,
}

#[derive(Clone, Copy)]
struct Circle { x: f64, y: f64, r: f64 }

/// Put circle c tangent to circles a and b (d3-hierarchy `place`).
fn place(b: Circle, a: Circle, c: &mut Circle) {
    let (dx, dy) = (b.x - a.x, b.y - a.y);
    let d2 = dx * dx + dy * dy;
    if d2 != 0.0 {
        let (a2, b2) = (pow(a.r + c.r, 2.0), pow(b.r + c.r, 2.0));
        if a2 > b2 {
            let x = (d2 + b2 - a2) / (2.0 * d2);
            let y = max_zero(b2 / d2 - x * x).sqrt();
            c.x = b.x - x * dx - y * dy;
            c.y = b.y - x * dy + y * dx;
        } else {
            let x = (d2 + a2 - b2) / (2.0 * d2);
            let y = max_zero(a2 / d2 - x * x).sqrt();
            c.x = a.x + x * dx - y * dy;
            c.y = a.y + x * dy + y * dx;
        }
    } else {
        c.x = a.x + c.r;
        c.y = a.y;
    }
}

/// `max(0.0, value)`.
fn max_zero(value: f64) -> f64 { if value > 0.0 { value } else { 0.0 } }

fn intersects(a: Circle, b: Circle) -> bool {
    let dr = a.r + b.r - 1e-6;
    let (dx, dy) = (b.x - a.x, b.y - a.y);
    dr > 0.0 && dr * dr > dx * dx + dy * dy
}

fn encloses_not(a: Circle, b: Circle) -> bool {
    let (dr, dx, dy) = (a.r - b.r, b.x - a.x, b.y - a.y);
    dr < 0.0 || dr * dr < dx * dx + dy * dy
}

fn encloses_weak(a: Circle, b: Circle) -> bool {
    let mut largest = a.r;
    if b.r > largest { largest = b.r; }
    if 1.0 > largest { largest = 1.0; }
    let dr = a.r - b.r + largest * 1e-9;
    let (dx, dy) = (b.x - a.x, b.y - a.y);
    dr > 0.0 && dr * dr > dx * dx + dy * dy
}

fn encloses_all(circle: Circle, basis: &[Circle]) -> bool { basis.iter().all(|item| encloses_weak(circle, *item)) }

fn pair(a: Circle, b: Circle) -> Result<Circle> {
    let (dx, dy, dr) = (b.x - a.x, b.y - a.y, b.r - a.r);
    let distance = (dx * dx + dy * dy).sqrt();
    if distance == 0.0 { return Err(internal("Two task circles coincide.")); }
    Ok(Circle { x: (a.x + b.x + dx / distance * dr) / 2.0, y: (a.y + b.y + dy / distance * dr) / 2.0, r: (distance + a.r + b.r) / 2.0 })
}

fn triple(a: Circle, b: Circle, c: Circle) -> Result<Circle> {
    let (x1, y1, r1) = (a.x, a.y, a.r);
    let (a2, a3) = (x1 - b.x, x1 - c.x);
    let (b2, b3) = (y1 - b.y, y1 - c.y);
    let (c2, c3) = (b.r - r1, c.r - r1);
    let d1 = x1 * x1 + y1 * y1 - r1 * r1;
    let d2 = d1 - b.x * b.x - b.y * b.y + b.r * b.r;
    let d3 = d1 - c.x * c.x - c.y * c.y + c.r * c.r;
    let ab = a3 * b2 - a2 * b3;
    if ab == 0.0 { return Err(internal("Three task circles are collinear.")); }
    let xa = (b2 * d3 - b3 * d2) / (ab * 2.0) - x1;
    let xb = (b3 * c2 - b2 * c3) / ab;
    let ya = (a3 * d2 - a2 * d3) / (ab * 2.0) - y1;
    let yb = (a2 * c3 - a3 * c2) / ab;
    let aa = xb * xb + yb * yb - 1.0;
    let bb = 2.0 * (r1 + xa * xb + ya * yb);
    let cc = xa * xa + ya * ya - r1 * r1;
    let radius = if aa.abs() > 1e-6 {
        let discriminant = bb * bb - 4.0 * aa * cc;
        if discriminant < 0.0 { return Err(internal("The task circles have no enclosing circle.")); }
        -((bb + discriminant.sqrt()) / (2.0 * aa))
    } else {
        if bb == 0.0 { return Err(internal("The task circles have no enclosing circle.")); }
        -(cc / bb)
    };
    Ok(Circle { x: x1 + xa + xb * radius, y: y1 + ya + yb * radius, r: radius })
}

fn enclosing_basis(basis: &[Circle]) -> Result<Circle> {
    match basis {
        [one] => Ok(*one),
        [a, b] => pair(*a, *b),
        [a, b, c] => triple(*a, *b, *c),
        _ => Err(internal("The task circles have no supporting basis.")),
    }
}

fn extend(basis: &[Circle], point: Circle) -> Result<Vec<Circle>> {
    if encloses_all(point, basis) { return Ok(vec![point]); }
    for item in basis {
        if encloses_not(point, *item) && encloses_all(pair(*item, point)?, basis) { return Ok(vec![*item, point]); }
    }
    for i in 0..basis.len().saturating_sub(1) {
        for j in i + 1..basis.len() {
            let (a, b) = (basis[i], basis[j]);
            if encloses_not(pair(a, b)?, point) && encloses_not(pair(a, point)?, b) && encloses_not(pair(b, point)?, a)
                && encloses_all(triple(a, b, point)?, basis) {
                return Ok(vec![a, b, point]);
            }
        }
    }
    Err(internal("The task circles could not be enclosed by their supporting circles."))
}

/// The minimum enclosing circle from d3-hierarchy's support basis, with a fixed shuffle.
fn enclose(circles: &[Circle], clock: Clock) -> Result<(f64, f64, f64)> {
    let mut ordered = circles.to_vec();
    let mut seed: u64 = 1;
    for remaining in (1..=ordered.len()).rev() {
        seed = (1664525 * seed + 1013904223) % 4294967296;
        let index = (seed as f64 / 4294967296.0 * remaining as f64).floor() as usize;
        ordered.swap(remaining - 1, index);
    }
    let (mut index, mut basis, mut enclosing): (usize, Vec<Circle>, Option<Circle>) = (0, Vec::new(), None);
    while index < ordered.len() {
        clock.check()?;
        let point = ordered[index];
        if enclosing.is_some_and(|circle| encloses_weak(circle, point)) {
            index += 1;
        } else {
            basis = extend(&basis, point)?;
            enclosing = Some(enclosing_basis(&basis)?);
            index = 0;
        }
    }
    Ok(enclosing.map_or((0.0, 0.0, 0.0), |circle| (circle.x, circle.y, circle.r)))
}

/// Front-chain packing of sibling circles (d3-hierarchy `packSiblings`).
fn pack_siblings(circles: &mut [Circle], clock: Clock) -> Result<f64> {
    let n = circles.len();
    if n == 0 { return Ok(0.0); }
    circles[0].x = 0.0;
    circles[0].y = 0.0;
    if n == 1 { return Ok(circles[0].r); }
    circles[0].x = -circles[1].r;
    circles[1].x = circles[0].r;
    circles[1].y = 0.0;
    if n > 2 {
        let (first, second) = (circles[0], circles[1]);
        place(second, first, &mut circles[2]);
        let (mut next, mut previous) = (vec![0usize; n], vec![0usize; n]);
        let (mut a, mut b) = (0usize, 1usize);
        next[0] = 1; previous[2] = 1;
        next[1] = 2; previous[0] = 2;
        next[2] = 0; previous[1] = 0;
        let score = |circles: &[Circle], next: &[usize], item: usize| {
            let (p, q) = (circles[item], circles[next[item]]);
            let pq = p.r + q.r;
            let dx = (p.x * q.r + q.x * p.r) / pq;
            let dy = (p.y * q.r + q.y * p.r) / pq;
            dx * dx + dy * dy
        };
        let mut i = 3;
        while i < n {
            clock.check()?;
            let (first, second) = (circles[a], circles[b]);
            place(first, second, &mut circles[i]);
            let c = i;
            let (mut j, mut k, mut sj, mut sk) = (next[b], previous[a], circles[b].r, circles[a].r);
            let mut restart = false;
            loop {
                if sj <= sk {
                    if intersects(circles[j], circles[c]) {
                        b = j;
                        next[a] = b;
                        previous[b] = a;
                        restart = true;
                        break;
                    }
                    sj += circles[j].r;
                    j = next[j];
                } else {
                    if intersects(circles[k], circles[c]) {
                        a = k;
                        next[a] = b;
                        previous[b] = a;
                        restart = true;
                        break;
                    }
                    sk += circles[k].r;
                    k = previous[k];
                }
                if j == next[k] { break; }
            }
            if restart { continue; }
            previous[c] = a;
            next[c] = b;
            next[a] = c;
            previous[b] = c;
            b = c;
            let (mut best, mut best_score, mut item) = (a, score(circles, &next, a), next[c]);
            while item != b {
                let item_score = score(circles, &next, item);
                if item_score < best_score {
                    best = item;
                    best_score = item_score;
                }
                item = next[item];
            }
            a = best;
            b = next[a];
            i += 1;
        }
    }
    let (cx, cy, radius) = enclose(circles, clock)?;
    for circle in circles.iter_mut() {
        circle.x -= cx;
        circle.y -= cy;
    }
    Ok(radius)
}

struct Drawing<'a> {
    theme: &'a Theme,
    nodes: Vec<Node>,
    metrics: HashMap<(String, i64), (f64, f64, f64)>,
    clock: Clock,
}

impl Drawing<'_> {
    fn outline_width(&self, node: usize) -> Result<f64> {
        let node = &self.nodes[node];
        if node.root { return Ok(0.0); }
        let border = self.theme.border(&node.priority)?;
        let width = if border.truthy() { border.as_f64() } else { 0.9 };
        Ok(width * if node.week == "both" && !node.priority.is_empty() { 2.0 } else { 1.0 })
    }

    /// Pack the outer ink footprints; the enclosing border lies outside the children.
    fn layout(&mut self, node: usize, unit: f64) -> Result<f64> {
        self.clock.check()?;
        if self.nodes[node].children.is_empty() {
            let r = ((self.nodes[node].complexity + 1) as f64).sqrt() * unit;
            self.nodes[node].r = r;
            return Ok(r);
        }
        let children = self.nodes[node].children.clone();
        for &child in &children { self.layout(child, unit)?; }
        let mut order: Vec<usize> = (0..children.len()).collect();
        order.sort_by(|&x, &y| (-self.nodes[children[x]].r).partial_cmp(&(-self.nodes[children[y]].r)).unwrap_or(std::cmp::Ordering::Equal));
        let mut circles: Vec<Circle> = order.iter().map(|&index| Circle { x: 0.0, y: 0.0, r: self.nodes[children[index]].r }).collect();
        let radius = pack_siblings(&mut circles, self.clock)?;
        for (circle, &index) in circles.iter().zip(&order) {
            let child = &mut self.nodes[children[index]];
            child.dx = circle.x;
            child.dy = circle.y;
        }
        let r = radius + self.outline_width(node)?;
        self.nodes[node].r = r;
        Ok(r)
    }

    fn fit_layout(&mut self, node: usize, radius: f64) -> Result<()> {
        let mut unit = radius / self.layout(node, 1.0)?;
        for _ in 0..60 {
            self.clock.check()?;
            let measured = self.layout(node, unit)?;
            if (measured - radius).abs() <= FIT_TOLERANCE * radius { return Ok(()); }
            unit *= radius / measured;
        }
        Err(internal("The task tree could not be fitted to its drawing area."))
    }

    fn position(&mut self, node: usize, x: f64, y: f64, out: &mut Vec<usize>, parent: Option<usize>) {
        let scale = 1.0;
        let index = out.len();
        let current = &mut self.nodes[node];
        current.cx = x;
        current.cy = y;
        current.big_r = current.r * scale;
        current.parent = parent;
        current.index = index;
        out.push(node);
        for child in self.nodes[node].children.clone() {
            let (dx, dy) = (self.nodes[child].dx, self.nodes[child].dy);
            self.position(child, x + dx * scale, y + dy * scale, out, Some(index));
        }
    }

    fn text_metrics(&mut self, value: &str, weight: i64) -> Result<(f64, f64, f64)> {
        if let Some(found) = self.metrics.get(&(value.to_owned(), weight)) { return Ok(*found); }
        let face = if weight == 600 { text::bold() } else { text::regular() };
        let (length, left, top, right, bottom) = face.measure(value).map_err(Failure::Internal)?;
        let width = if (right - left) > length { (right - left) as f64 } else { length as f64 };
        let result = (width / 1000.0, top as f64 / 1000.0, bottom as f64 / 1000.0);
        self.metrics.insert((value.to_owned(), weight), result);
        Ok(result)
    }

    fn visible_due(&self, node: usize) -> Option<Date> {
        let node = &self.nodes[node];
        if !node.priority.is_empty() && !DUE_CLOSED.contains(&node.status.as_str()) { node.due } else { None }
    }

    /// Fit measured glyph bounds into the chords occupied by each line.
    fn fitted_lines(&mut self, node: usize, radius: f64) -> Result<Option<Label>> {
        let weight = if self.nodes[node].children.is_empty() { 500 } else { 600 };
        let title = self.nodes[node].title.clone();
        let mut words: Vec<String> = exact::split(&title).into_iter().map(str::to_owned).collect();
        let due = self.visible_due(node);
        if let Some(date) = due { words.push(date.day_month_year("\u{a0}")); }
        let mut best: Option<Label> = None;
        let first = if due.is_some() { 2 } else { 1 };
        for count in first..=words.len().min(6) {
            let mut low = 0.01;
            let mut high = if radius * 1.2 < 24.0 { radius * 1.2 } else { 24.0 };
            for _ in 0..20 {
                let middle = (low + high) / 2.0;
                if self.wrapped(&words, count, due.is_some(), radius, middle, weight)?.is_none() { high = middle; } else { low = middle; }
            }
            if let Some(lines) = self.wrapped(&words, count, due.is_some(), radius, low, weight)? {
                if !lines.is_empty() && best.as_ref().is_none_or(|label| low > label.size() + 0.01) {
                    let lines = lines.into_iter().map(|value| {
                        let (_, top, bottom) = self.text_metrics(&value, weight)?;
                        let middle = exact::sum(&[0.0 + top, bottom]) / 2.0;
                        Ok((value, middle))
                    }).collect::<Result<_>>()?;
                    best = Some(Label::Lines { size: low, weight, lines });
                }
            }
        }
        Ok(best)
    }

    fn wrapped(&mut self, words: &[String], count: usize, due: bool, radius: f64, size: f64, weight: i64) -> Result<Option<Vec<String>>> {
        let mut memo = HashMap::new();
        self.visit(&Wrap { words, count, due, radius, size, weight }, 0, 0, &mut memo)
    }

    /// Whether `words[start..end]` fits the chord of its line.
    fn fits(&mut self, wrap: &Wrap, centre: f64, start: usize, end: usize) -> Result<(bool, String)> {
        let value = wrap.words[start..end].join(" ");
        let (width, top, bottom) = self.text_metrics(&value, wrap.weight)?;
        let (radius, size) = (wrap.radius, wrap.size);
        let far = centre.abs() + (bottom - top) * size / 2.0 + size * LABEL_CLEARANCE;
        let fits = !(far >= radius || width * size + size * LABEL_CLEARANCE * 2.0 > 2.0 * (radius * radius - far * far).sqrt());
        Ok((fits, value))
    }

    /// The last end up to `last` whose line still fits. Adding words never narrows or flattens a line,
    /// so every longer line fails too; the search measures only lines up to twice that length.
    fn longest(&mut self, wrap: &Wrap, centre: f64, start: usize, last: usize) -> Result<usize> {
        if last <= start || !self.fits(wrap, centre, start, start + 1)?.0 { return Ok(start); }
        let (mut fitting, mut step) = (start + 1, 1);
        while fitting + step <= last && self.fits(wrap, centre, start, fitting + step)?.0 { fitting += step; step *= 2; }
        let mut failing = (fitting + step).min(last + 1);
        while failing - fitting > 1 {
            let middle = fitting + (failing - fitting) / 2;
            if self.fits(wrap, centre, start, middle)?.0 { fitting = middle; } else { failing = middle; }
        }
        Ok(fitting)
    }

    fn visit(&mut self, wrap: &Wrap, line: usize, start: usize, memo: &mut HashMap<(usize, usize), Option<Vec<String>>>) -> Result<Option<Vec<String>>> {
        if let Some(found) = memo.get(&(line, start)) { return Ok(found.clone()); }
        self.clock.check()?;
        let (words, count) = (wrap.words, wrap.count);
        let result = 'search: {
            if line == count { break 'search if start == words.len() { Some(Vec::new()) } else { None }; }
            if wrap.due && line == count - 1 && start != words.len() - 1 { break 'search None; }
            let centre = (line as f64 - (count - 1) as f64 / 2.0) * LINE_HEIGHT * wrap.size;
            let last = self.longest(wrap, centre, start, words.len() - (count - line - 1))?;
            for end in (start + 1..=last).rev() {
                let (fits, value) = self.fits(wrap, centre, start, end)?;
                if !fits { continue; }
                if let Some(rest) = self.visit(wrap, line + 1, end, memo)? {
                    let mut lines = vec![value];
                    lines.extend(rest);
                    break 'search Some(lines);
                }
            }
            None
        };
        memo.insert((line, start), result.clone());
        Ok(result)
    }

    /// The free arcs inside a parent's border: (start, start is the integer 0, end, radius).
    fn free_arcs(&self, node: usize, size: f64) -> Result<Vec<(f64, bool, f64, f64)>> {
        let inner = self.nodes[node].big_r - self.outline_width(node)?;
        let radius = inner - size * 0.6;
        if radius <= 0.0 { return Ok(Vec::new()); }
        let current = &self.nodes[node];
        let mut blocked: Vec<(f64, bool, f64)> = Vec::new();
        for &child in &current.children {
            let child = &self.nodes[child];
            let (dx, dy) = (child.cx - current.cx, child.cy - current.cy);
            let distance = exact::hypot(dx, dy);
            let expanded = child.big_r + size * 0.65;
            if distance == 0.0 {
                if radius <= expanded { return Ok(Vec::new()); }
                continue;
            }
            let cosine = (radius * radius + distance * distance - expanded * expanded) / (2.0 * radius * distance);
            if cosine <= -1.0 { return Ok(Vec::new()); }
            if cosine >= 1.0 { continue; }
            let (middle, half) = (exact::modulo(libm::atan2(dy, dx), TAU), libm::acos(cosine));
            let (start, end) = (middle - half, middle + half);
            for shift in [-TAU, 0.0, TAU] {
                let shifted = start + shift;
                let (a, integer) = if shifted > 0.0 { (shifted, false) } else { (0.0, true) };
                let b = if end + shift < TAU { end + shift } else { TAU };
                if a < b { blocked.push((a, integer, b)); }
            }
        }
        blocked.sort_by(|x, y| x.0.partial_cmp(&y.0).unwrap_or(std::cmp::Ordering::Equal).then(x.2.partial_cmp(&y.2).unwrap_or(std::cmp::Ordering::Equal)));
        let mut merged: Vec<(f64, bool, f64)> = Vec::new();
        for (start, integer, end) in blocked {
            match merged.last_mut() {
                Some(last) if start <= last.2 => { last.2 = if last.2 > end { last.2 } else { end }; }
                _ => merged.push((start, integer, end)),
            }
        }
        if merged.is_empty() { return Ok(vec![(0.0, true, TAU, radius)]); }
        let mut free: Vec<(f64, bool, f64, f64)> = merged.windows(2).map(|pair| (pair[0].2, false, pair[1].0, radius)).collect();
        free.push((merged[merged.len() - 1].2, false, merged[0].0 + TAU, radius));
        Ok(free.into_iter().filter(|(a, _, b, _)| b > a).collect())
    }

    fn plan_label(&mut self, node: usize) -> Result<Option<Label>> {
        if self.nodes[node].children.is_empty() {
            let radius = self.nodes[node].big_r - self.outline_width(node)?;
            return self.fitted_lines(node, if radius > 0.1 { radius } else { 0.1 });
        }
        let mut value = self.nodes[node].title.clone();
        if self.visible_due(node).is_some() {
            value += " · ";
            value += &self.nodes[node].due.expect("a visible due date exists").day_month_year(" ");
        }
        let scaled = self.nodes[node].big_r * 0.28;
        let mut size = if scaled < 30.0 { scaled } else { 30.0 };
        while size >= 2.5 {
            self.clock.check()?;
            let width = self.text_metrics(&value, 600)?.0 * size;
            let candidates: Vec<_> = self.free_arcs(node, size)?.into_iter().filter(|(a, _, b, r)| (b - a) * r >= width + size).collect();
            let key = |arc: &(f64, bool, f64, f64)| (arc.2 - arc.0, -libm::sin((arc.0 + arc.2) / 2.0));
            let mut best: Option<(f64, bool, f64, f64)> = None;
            for candidate in candidates {
                let better = match best {
                    None => true,
                    Some(current) => {
                        let (k1, k0) = (key(&candidate), key(&current));
                        if k1.0 != k0.0 { k1.0 > k0.0 } else { k1.1 > k0.1 }
                    }
                };
                if better { best = Some(candidate); }
            }
            if let Some((start, start_integer, end, radius)) = best {
                return Ok(Some(Label::Arc { size, radius, start, start_integer, end, text: value }));
            }
            size *= 0.92;
        }
        Ok(None)
    }

    fn fill_of(&self, node: usize) -> Result<String> {
        let current = &self.nodes[node];
        if self.theme.workflow.is_none() && !current.children.is_empty() && current.priority.is_empty() { return Ok("none".into()); }
        let due = if self.theme.workflow.is_some() { None } else { current.due_fill.clone() };
        match due {
            Some(fill) if !fill.is_empty() => Ok(fill),
            _ => Ok(self.theme.status(&current.status)?.2.clone()),
        }
    }

    fn stroke_of(&self, node: usize) -> Result<(String, Json)> {
        let current = &self.nodes[node];
        let width = self.theme.border(&current.priority)?.clone();
        let colour = self.theme.week(&current.week)?.2.clone();
        if !width.truthy() { return Ok((self.theme.branch.clone(), Json::Float(0.9))); }
        Ok((colour, width))
    }

    fn draw_label(&self, node: usize, defs: &mut Vec<String>) -> Result<String> {
        let current = &self.nodes[node];
        let Some(config) = &current.label else { return Ok(String::new()) };
        let size = config.size();
        let status = self.theme.status(&current.status)?;
        let colour = if self.theme.workflow.is_some() {
            status.3.clone()
        } else if !current.priority.is_empty() {
            current.due_ink.clone().filter(|ink| !ink.is_empty()).unwrap_or_else(|| status.3.clone())
        } else {
            INK.to_owned()
        };
        let mut background = self.fill_of(node)?;
        if background == "none" { background = SURFACE.into(); }
        let index = current.index;
        let common = format!("id=\"label{index}\" data-label-for=\"{index}\" font-size=\"{}\" font-weight=\"{}\" fill=\"{colour}\" stroke=\"{background}\" stroke-width=\"{}\" paint-order=\"stroke\" text-anchor=\"middle\"",
                             fixed(size, 4), config.weight(), fixed(size * 0.08, 4));
        match config {
            Label::Lines { lines, .. } => {
                let mut spans = String::new();
                for (i, (text, middle)) in lines.iter().enumerate() {
                    let y = current.cy + 0.0 + ((i as f64 - (lines.len() - 1) as f64 / 2.0) * LINE_HEIGHT - middle) * size;
                    let _ = write!(spans, "<tspan id=\"label{index}-line{i}\" x=\"{}\" y=\"{}\">{}</tspan>", fixed(current.cx + 0.0, 4), fixed(y, 4), escape(text));
                }
                Ok(format!("<text {common}>{spans}</text>"))
            }
            Label::Arc { radius, start, end, text, .. } => {
                let (mut start, mut end, radius) = (*start, *end, *radius);
                let sweep = if libm::sin((start + end) / 2.0) < 0.0 { 1 } else { 0 };
                if sweep == 0 { std::mem::swap(&mut start, &mut end); }
                let (x1, y1) = (current.cx + radius * libm::cos(start), current.cy + radius * libm::sin(start));
                let (x2, y2) = (current.cx + radius * libm::cos(end), current.cy + radius * libm::sin(end));
                let ident = format!("arc{index}");
                defs.push(format!("<path id=\"{ident}\" d=\"M {} {} A {} {} 0 {} {sweep} {} {}\"/>", fixed(x1, 4), fixed(y1, 4), fixed(radius, 4), fixed(radius, 4),
                                  i32::from((end - start).abs() > PI), fixed(x2, 4), fixed(y2, 4)));
                Ok(format!("<text {common} dominant-baseline=\"middle\"><textPath href=\"#{ident}\" xlink:href=\"#{ident}\" startOffset=\"50%\">{}</textPath></text>", escape(text)))
            }
        }
    }

    fn hover_of(&self, node: usize) -> String {
        let current = &self.nodes[node];
        let code = format!("{}{}{}", current.status, current.priority, current.complexity);
        let due = current.due.map(|date| format!("due {}", date.iso())).unwrap_or_default();
        [code.as_str(), current.title.as_str(), "-", current.description.as_str(), current.id.as_str(), due.as_str()]
            .into_iter().filter(|part| !part.is_empty()).collect::<Vec<_>>().join(" ")
    }

    fn legend_svg(&self, x: i64, mut y: i64) -> Result<Vec<String>> {
        let theme = self.theme;
        let mut parts = vec![format!("<text x=\"{x}\" y=\"{y}\" font-size=\"16\" font-weight=\"600\" fill=\"{INK}\">Status</text>")];
        y += 14;
        for (_, name, fill, _) in &theme.status {
            y += 24;
            parts.push(format!("<circle cx=\"{}\" cy=\"{}\" r=\"9\" fill=\"{fill}\" stroke=\"{GREY}\" stroke-width=\"1\"/>", x + 9, y - 5));
            parts.push(format!("<text x=\"{}\" y=\"{y}\" font-size=\"13\" fill=\"{INK}\">{}</text>", x + 26, escape(name)));
        }
        y += 24;
        parts.push(format!("<circle cx=\"{}\" cy=\"{}\" r=\"9\" fill=\"none\" stroke=\"{}\" stroke-width=\"0.9\"/>", x + 9, y - 5, theme.branch));
        parts.push(format!("<text x=\"{}\" y=\"{y}\" font-size=\"13\" fill=\"{INK}\">branch of the structure</text>", x + 26));
        y += 40;
        parts.push(format!("<text x=\"{x}\" y=\"{y}\" font-size=\"16\" font-weight=\"600\" fill=\"{INK}\">Priority</text>"));
        y += 14;
        let priorities: Vec<(String, String)> = match &theme.workflow {
            Some(workflow) => list(workflow, "priorities")?.iter().map(|priority| Ok((string(priority, "code")?, string(priority, "label")?))).collect::<Result<_>>()?,
            None => [("H", "high"), ("M", "medium"), ("L", "low")].iter().map(|(code, name)| (code.to_string(), name.to_string())).collect(),
        };
        for (letter, name) in &priorities {
            y += 24;
            parts.push(format!("<circle cx=\"{}\" cy=\"{}\" r=\"9\" fill=\"#FFFFFF\" stroke=\"{QUIET}\" stroke-width=\"{}\"/>", x + 9, y - 5, theme.border(letter)?.number_text()));
            parts.push(format!("<text x=\"{}\" y=\"{y}\" font-size=\"13\" fill=\"{INK}\">{} {}</text>", x + 26, escape(letter), escape(name)));
        }
        if theme.workflow.is_none() {
            y += 40;
            parts.push(format!("<text x=\"{x}\" y=\"{y}\" font-size=\"16\" font-weight=\"600\" fill=\"{INK}\">Border colour</text>"));
            y += 14;
            for (key, name, colour) in &theme.week {
                y += 24;
                parts.push(format!("<circle cx=\"{}\" cy=\"{}\" r=\"{}\" fill=\"#FFFFFF\" stroke=\"{colour}\" stroke-width=\"3\"/>", x + 9, y - 5, if key == "both" { "7.5" } else { "9" }));
                if key == "both" {
                    parts.push(format!("<circle cx=\"{}\" cy=\"{}\" r=\"10.5\" fill=\"none\" stroke=\"{ORANGE}\" stroke-width=\"3\"/>", x + 9, y - 5));
                }
                parts.push(format!("<text x=\"{}\" y=\"{y}\" font-size=\"13\" fill=\"{INK}\">{}</text>", x + 26, escape(name)));
            }
        }
        if !theme.due_legend.is_empty() {
            y += 40;
            parts.push(format!("<text x=\"{x}\" y=\"{y}\" font-size=\"16\" font-weight=\"600\" fill=\"{INK}\">Due date</text>"));
            y += 14;
        }
        for (name, colour) in &theme.due_legend {
            y += 24;
            parts.push(format!("<circle cx=\"{}\" cy=\"{}\" r=\"9\" fill=\"{colour}\" stroke=\"{GREY}\" stroke-width=\"1\"/>", x + 9, y - 5));
            parts.push(format!("<text x=\"{}\" y=\"{y}\" font-size=\"13\" fill=\"{INK}\">{}</text>", x + 26, escape(name)));
        }
        y += 40;
        parts.push(format!("<text x=\"{x}\" y=\"{y}\" font-size=\"16\" font-weight=\"600\" fill=\"{INK}\">Size</text>"));
        y += 22;
        parts.push(format!("<text x=\"{x}\" y=\"{y}\" font-size=\"13\" fill=\"{INK}\">area grows with complexity,</text>"));
        y += 18;
        parts.push(format!("<text x=\"{x}\" y=\"{y}\" font-size=\"13\" fill=\"{INK}\">9 is ten times the area of 0</text>"));
        Ok(parts)
    }

    fn draw_svg(&mut self, order: &[usize], title: &str) -> Result<String> {
        let drawn = &order[1..];
        let mut first = f64::INFINITY;
        for (position, &node) in drawn.iter().enumerate() {
            let top = self.nodes[node].cy - self.nodes[node].big_r;
            if position == 0 || top < first { first = top; }
        }
        for &node in order { self.nodes[node].cy += HEAD as f64 - first; }
        let mut bottom = f64::NEG_INFINITY;
        for (position, &node) in drawn.iter().enumerate() {
            let lower = self.nodes[node].cy + self.nodes[node].big_r;
            if position == 0 || lower > bottom { bottom = lower; }
        }
        let width = MARGIN * 3 + PLOT + SIDE;
        let height = (if (HEAD + 600) as f64 > bottom { (HEAD + 600) as f64 } else { bottom }) + MARGIN as f64;
        let family = &text::regular().family;
        let mut parts = vec![
            format!("<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:xlink=\"http://www.w3.org/1999/xlink\" width=\"{width}\" height=\"{}\" viewBox=\"0 0 {width} {}\" font-family=\"TaskTree, {family}, sans-serif\">", fixed(height, 0), fixed(height, 0)),
            format!("<title>{}</title><style>{}</style>", escape(title), font_css()),
            format!("<rect width=\"100%\" height=\"100%\" fill=\"{SURFACE}\"/>"),
        ];
        for &node in drawn {
            self.clock.check()?;
            let (colour, stroke) = self.stroke_of(node)?;
            let current = &self.nodes[node];
            let both = current.week == "both" && !current.priority.is_empty();
            let width_value = stroke.as_f64();
            parts.push(format!("<circle cx=\"{}\" cy=\"{}\" r=\"{}\" fill=\"{}\" stroke=\"{}\" stroke-width=\"{}\"><title>{}</title></circle>",
                               fixed(current.cx, 4), fixed(current.cy, 4), fixed(current.big_r - width_value / 2.0, 4), self.fill_of(node)?,
                               if both { ORANGE } else { &colour }, stroke.number_text(), escape(&self.hover_of(node))));
            if both {
                parts.push(format!("<circle cx=\"{}\" cy=\"{}\" r=\"{}\" fill=\"none\" stroke=\"{colour}\" stroke-width=\"{}\" pointer-events=\"none\"/>",
                                   fixed(current.cx, 4), fixed(current.cy, 4), fixed(current.big_r - width_value * 1.5, 4), stroke.number_text()));
            }
        }
        let mut defs = Vec::new();
        for &node in drawn {
            self.clock.check()?;
            let label = self.plan_label(node)?;
            self.nodes[node].label = label;
            let text = self.draw_label(node, &mut defs)?;
            if !text.is_empty() { parts.push(text); }
        }
        if !defs.is_empty() { parts.insert(2, format!("<defs>{}</defs>", defs.concat())); }
        parts.extend(self.legend_svg(MARGIN * 2 + PLOT, HEAD + 20)?);
        parts.push("</svg>".into());
        Ok(parts.join("\n") + "\n")
    }

    fn draw_html(&self, order: &[usize], title: &str) -> Result<String> {
        let theme = self.theme;
        let mut data = Vec::new();
        for &node in order {
            self.clock.check()?;
            let current = &self.nodes[node];
            data.push(Json::Dict(vec![
                ("parent".into(), current.parent.map_or(Json::Null, |parent| Json::Int(parent as i128))),
                ("x".into(), Json::Float(exact::round4(current.cx))), ("y".into(), Json::Float(exact::round4(current.cy))),
                ("r".into(), Json::Float(exact::round4(current.big_r))),
                ("label".into(), current.label.as_ref().map_or(Json::Null, Label::to_py)),
                ("title".into(), Json::str(&current.title)), ("description".into(), Json::str(&current.description)), ("id".into(), Json::str(&current.id)),
                ("status".into(), Json::str(&current.status)), ("priority".into(), Json::str(&current.priority)), ("complexity".into(), Json::Int(current.complexity.into())),
                ("week".into(), Json::str(&current.week)), ("children".into(), Json::Bool(!current.children.is_empty())),
                ("hover".into(), Json::Str(if current.parent.is_some() { self.hover_of(node) } else { String::new() })),
                ("due".into(), Json::Str(current.due.map(|date| date.iso()).unwrap_or_default())),
                ("dueFill".into(), Json::Str(current.due_fill.clone().unwrap_or_default())), ("dueInk".into(), Json::Str(current.due_ink.clone().unwrap_or_default())),
            ]));
        }
        let theme_value = Json::Dict(vec![
            ("ink".into(), Json::str(INK)), ("surface".into(), Json::str(SURFACE)), ("quiet".into(), Json::str(QUIET)), ("grey".into(), Json::str(GREY)),
            ("branch".into(), Json::str(&theme.branch)), ("orange".into(), Json::str(ORANGE)), ("lineHeight".into(), Json::Float(LINE_HEIGHT)),
            ("minFont".into(), Json::Float(MIN_FONT)), ("workflow".into(), Json::Bool(theme.workflow.as_ref().is_some_and(Json::truthy))),
            ("priorities".into(), theme.workflow.as_ref().and_then(|workflow| workflow.get("priorities").cloned()).unwrap_or(Json::Null)),
            ("statuses".into(), theme.workflow.as_ref().and_then(|workflow| workflow.get("statuses").cloned()).unwrap_or(Json::Null)),
        ]);
        let status = Json::Dict(theme.status.iter().map(|(marker, label, fill, ink)| (marker.clone(), Json::List(vec![Json::str(label), Json::str(fill), Json::str(ink)]))).collect());
        let week = Json::Dict(theme.week.iter().map(|(key, name, colour)| (key.clone(), Json::List(vec![Json::str(name), Json::str(colour)]))).collect());
        let border = Json::Dict(theme.border.clone());
        let due = Json::List(theme.due_legend.iter().map(|(name, colour)| Json::List(vec![Json::str(name), Json::str(colour)])).collect());
        let family = &text::regular().family;
        let mut page = PAGE.replace("__FONTS__", "").replace("__FONT_FAMILY__", &format!("TaskTree, {family}, sans-serif"));
        for (name, value) in [("__INK__", INK.to_owned()), ("__SURFACE__", SURFACE.to_owned()), ("__QUIET__", QUIET.to_owned()),
                              ("__DUE__", script_json(&due)), ("__STATUS__", script_json(&status)), ("__WEEK__", script_json(&week)),
                              ("__BORDER__", script_json(&border)), ("__THEME__", script_json(&theme_value))] {
            page = page.replace(name, &value);
        }
        // The title goes in last, so a project named after a placeholder keeps its name.
        page = page.replace("<h1>Task Tree</h1>", &format!("<h1>{}</h1>", escape(title)));
        let styles = page.split_once("<style>").and_then(|(_, rest)| rest.split_once("</style>")).map(|(styles, _)| styles).ok_or_else(|| internal("The page template has no style."))?;
        let body = page.split_once("<body>").map(|(_, rest)| rest.split_once("<script>").map_or(rest, |(body, _)| body)).ok_or_else(|| internal("The page template has no body."))?;
        let payload = Json::Dict(vec![
            ("NODES".into(), Json::List(data)), ("STATUS".into(), status), ("WEEK".into(), week), ("BORDER".into(), border), ("DUE".into(), due),
            ("THEME".into(), theme_value), ("styles".into(), Json::str(styles)), ("fonts".into(), Json::Str(font_css().to_owned())), ("body".into(), Json::str(body)),
        ]);
        Ok(format!("<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>{}</title><style>html,body{{margin:0;min-block-size:100%;}}task-tree-view{{display:block;}}</style></head><body><task-tree-view></task-tree-view><script type=\"application/json\" id=\"task-tree-data\">{}</script><script type=\"module\">{MODULE}\ndocument.querySelector('task-tree-view').setDocument(JSON.parse(document.getElementById('task-tree-data').textContent));</script></body></html>\n",
                   escape(title), script_json(&payload)))
    }
}

/// JSON to stand inside a `<script>` block: `<`, `>` and `&` escaped, so task text cannot end the block.
fn script_json(value: &Json) -> String { value.dumps().replace('<', "\\u003c").replace('>', "\\u003e").replace('&', "\\u0026") }

/// The `@font-face` rules that embed both font files.
fn font_css() -> &'static str {
    static CSS: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    CSS.get_or_init(|| [(500, text::REGULAR), (600, text::BOLD)].iter().map(|(weight, data)| format!(
        "@font-face{{font-family:TaskTree;font-weight:{weight};src:url(data:font/ttf;base64,{}) format(\"truetype\");}}",
        base64::engine::general_purpose::STANDARD.encode(data))).collect())
}

/// The lower-case words of letters and digits that a work log title matches.
fn normal(text: &str) -> String {
    text.to_lowercase().split(|c: char| !(c.is_ascii_lowercase() || c.is_ascii_digit())).filter(|word| !word.is_empty()).collect::<Vec<_>>().join(" ")
}

fn mark_weeks(nodes: &mut [Node], roots: &[usize], entries: &[String]) {
    for &node in roots {
        let title = format!(" {} ", normal(&nodes[node].title));
        let task = !nodes[node].priority.is_empty();
        if task && nodes[node].status != "❌" && !title.trim_matches(' ').is_empty() && entries.iter().any(|entry| format!(" {entry} ").contains(&title)) {
            nodes[node].week = if nodes[node].week == "next" { "both".into() } else { "this".into() };
        }
        let children = nodes[node].children.clone();
        mark_weeks(nodes, &children, entries);
    }
}

/// The red of a task close to or past its due date, and the ink that reads on it.
fn due_shade(node: &Node, today: Date) -> Option<(String, String)> {
    let due = node.due?;
    if DUE_CLOSED.contains(&node.status.as_str()) { return None; }
    let span = DUE_LEAST as f64 + (node.complexity * (DUE_MOST - DUE_LEAST)) as f64 / 9.0;
    let left = due.ordinal() - today.ordinal();
    if left as f64 > span { return None; }
    let raw = 1.0 - left as f64 / span;
    let depth = if 1.0 < (if raw > 0.0 { raw } else { 0.0 }) { 1.0 } else if raw > 0.0 { raw } else { 0.0 };
    let mut colour = String::from("#");
    for (light, dark) in DUE_LIGHT.iter().zip(DUE_DARK) {
        let _ = write!(colour, "{:02X}", exact::round_half_even(*light as f64 + (dark - light) as f64 * depth) as i64);
    }
    Some((colour, if depth >= 0.5 { "#FFFFFF".into() } else { INK.into() }))
}

fn mark_due(nodes: &mut [Node], roots: &[usize], today: Date) {
    for &node in roots {
        let shade = due_shade(&nodes[node], today);
        (nodes[node].due_fill, nodes[node].due_ink) = match shade { Some((fill, ink)) => (Some(fill), Some(ink)), None => (None, None) };
        let children = nodes[node].children.clone();
        mark_due(nodes, &children, today);
    }
}

/// The words of one label and the line count, size and weight they are fitted at.
struct Wrap<'a> { words: &'a [String], count: usize, due: bool, radius: f64, size: f64, weight: i64 }

/// Draw the stored tasks: the SVG picture and the self-contained interactive page.
pub fn draw(input: &serde_json::Value, deadline: Option<(std::time::Instant, u64)>) -> Result<(String, String)> {
    let settings = input.get("settings").map(Json::from_json).filter(Json::truthy);
    let theme = match settings {
        Some(workflow) => Theme::configure(workflow)?,
        None => Theme::original(),
    };
    let mut icons: Vec<(String, String)> = match &theme.workflow {
        Some(workflow) => list(workflow, "statuses")?.iter().map(|status| Ok((string(status, "id")?, string(status, "marker")?))).collect::<Result<_>>()?,
        None => ["open", "planned", "in_work", "merged", "done", "waiting", "dropped"].iter().zip(&theme.status).map(|(id, status)| (id.to_string(), status.0.clone())).collect(),
    };
    if !icons.iter().any(|(id, _)| id == "done") {
        if let Some((_, marker)) = icons.iter().rev().find(|(id, _)| id == "deployed").cloned() { icons.push(("done".into(), marker)); }
    }
    let icon = |id: &str| icons.iter().rev().find(|(key, _)| key == id).map(|(_, marker)| marker.clone()).ok_or_else(|| format!("No marker for the status {id}."));
    let mut tasks: Vec<Task> = serde_json::from_value(input.get("tasks").cloned().ok_or("The drawing has no tasks.")?).map_err(|error| format!("The tasks cannot be drawn: {error}"))?;
    tasks.sort_by_key(|task| task.order);
    let mut nodes = Vec::new();
    let mut by_id: HashMap<String, usize> = HashMap::new();
    let workflow = theme.workflow.is_some();
    for task in &tasks {
        by_id.insert(task.id.clone(), nodes.len());
        nodes.push(Node {
            status: icon(&task.status)?, priority: task.priority.clone(), complexity: task.complexity,
            due: task.due_date.as_deref().filter(|date| !date.is_empty()).map(Date::parse).transpose()?,
            title: task.title.clone(), description: task.description.clone(), id: format!("#{}", task.reference),
            week: if !workflow && task.next_week.unwrap_or(false) { "next".into() } else { String::new() },
            children: Vec::new(), root: false, due_fill: None, due_ink: None,
            r: 0.0, dx: 0.0, dy: 0.0, cx: 0.0, cy: 0.0, big_r: 0.0, parent: None, index: 0, label: None,
        });
    }
    let mut roots = Vec::new();
    for task in &tasks {
        let node = by_id[&task.id];
        match task.parent_id.as_ref().and_then(|parent| by_id.get(parent)) {
            Some(&parent) => nodes[parent].children.push(node),
            None => roots.push(node),
        }
    }
    let mut reached = vec![false; nodes.len()];
    let mut stack: Vec<(usize, usize)> = roots.iter().map(|&root| (root, 1)).collect();
    while let Some((node, depth)) = stack.pop() {
        if std::mem::replace(&mut reached[node], true) { return Err("The task hierarchy repeats a task.".into()); }
        if depth > MAX_DEPTH { return Err(format!("The task tree is nested deeper than {MAX_DEPTH} levels, which the renderer draws.").into()); }
        stack.extend(nodes[node].children.iter().map(|&child| (child, depth + 1)));
    }
    if !workflow {
        let entries: Vec<String> = match input.get("worked") {
            Some(serde_json::Value::Array(items)) => items.iter().map(|item| item.as_str().map(str::to_owned).ok_or("A worked entry is no text.")).collect::<std::result::Result<_, _>>()?,
            _ => Vec::new(),
        };
        mark_weeks(&mut nodes, &roots, &entries);
        let today = Date::parse(input.get("today").and_then(serde_json::Value::as_str).ok_or("The drawing has no date of today.")?)?;
        mark_due(&mut nodes, &roots, today);
    }
    let top = nodes.len();
    nodes.push(Node {
        status: theme.status.first().map(|status| status.0.clone()).ok_or("The workflow has no status.")?, priority: String::new(), complexity: 0, due: None,
        title: "All".into(), description: String::new(), id: String::new(), week: String::new(), children: roots, root: true, due_fill: None, due_ink: None,
        r: 0.0, dx: 0.0, dy: 0.0, cx: 0.0, cy: 0.0, big_r: 0.0, parent: None, index: 0, label: None,
    });
    let title = match input.get("name") {
        Some(serde_json::Value::String(name)) => name.clone(),
        None => "Task Tree".into(),
        Some(_) => return Err("The project name is no text.".into()),
    };
    let mut drawing = Drawing { theme: &theme, nodes, metrics: HashMap::new(), clock: Clock(deadline) };
    if drawing.nodes[top].children.is_empty() { return Err("Select at least one task to draw the tree.".into()); }
    drawing.fit_layout(top, PLOT as f64 / 2.0)?;
    let mut order = Vec::new();
    drawing.position(top, MARGIN as f64 + PLOT as f64 / 2.0, HEAD as f64 + PLOT as f64 / 2.0, &mut order, None);
    let svg = drawing.draw_svg(&order, &title)?;
    let html = drawing.draw_html(&order, &title)?;
    Ok((svg, html))
}
