//! The original task-tree renderer: nested bubbles as SVG and as a self-contained interactive page.
use std::{collections::VecDeque, sync::{Arc, atomic::{AtomicUsize, Ordering}}, time::{Duration, Instant}};
use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use tokio::sync::{Mutex, Semaphore};

mod musl;
mod exact;
mod text;
mod tree;

pub use tree::{Failure, MAX_DEPTH};

/// The stack of the drawing thread; the layout recurses once per hierarchy level up to `MAX_DEPTH`.
const STACK_BYTES: usize = 256 * 1024 * 1024;

#[derive(Serialize)]
pub struct Drawing { pub svg: String, pub html: String }

/// Draw the tasks of one project: `{"tasks", "name", "today", "settings"}` as the diagram endpoint passes them.
pub fn render(input: &Value) -> Result<Drawing, String> { render_within(input, None).map_err(|failure| failure.to_string()) }

/// Draw on a thread of its own, stopping with `Failure::TimeLimit` once `limit` has passed.
pub fn render_within(input: &Value, limit: Option<Duration>) -> Result<Drawing, Failure> {
    let input = input.clone();
    let deadline = match limit {
        None => None,
        Some(limit) => Some((Instant::now().checked_add(limit).ok_or_else(|| Failure::Internal(format!("The drawing time limit of {} seconds is beyond the system clock.", limit.as_secs())))?, limit.as_secs())),
    };
    std::thread::Builder::new().name("task-tree".into()).stack_size(STACK_BYTES)
        .spawn(move || tree::draw(&input, deadline))
        .map_err(|error| Failure::Internal(format!("The drawing thread could not start: {error}")))?
        .join().map_err(|_| Failure::Internal("The drawing stopped unexpectedly.".into()))?
        .map(|(svg, html)| Drawing { svg, html })
}

/// Draws one tree at a time within a time limit and keeps the eight most recent drawings.
pub struct Renderer {
    cache: Mutex<VecDeque<(Vec<u8>, Arc<Drawing>)>>,
    permits: Arc<Semaphore>,
    capacity: usize,
    limit: Duration,
    active: Arc<AtomicUsize>,
    peak: Arc<AtomicUsize>,
    drawn: Arc<AtomicUsize>,
}
impl Default for Renderer {
    fn default() -> Self { Self::new(Duration::from_secs(60)) }
}
impl Renderer {
    pub fn new(limit: Duration) -> Self {
        Self { cache: Mutex::new(VecDeque::new()), permits: Arc::new(Semaphore::new(1)), capacity: 8, limit,
               active: Arc::new(AtomicUsize::new(0)), peak: Arc::new(AtomicUsize::new(0)), drawn: Arc::new(AtomicUsize::new(0)) }
    }

    async fn cached(&self, key: &[u8]) -> Option<Arc<Drawing>> {
        self.cache.lock().await.iter().find(|(id, _)| id == key).map(|(_, drawing)| drawing.clone())
    }

    pub async fn draw(&self, input: &Value) -> Result<Arc<Drawing>, Failure> {
        // A drawing with a workflow does not read `today`, so the date stays out of its cache key.
        let mut keyed = input.clone();
        if input.get("settings").is_some_and(|settings| exact::Json::from_json(settings).truthy()) { if let Some(fields) = keyed.as_object_mut() { fields.remove("today"); } }
        let bytes = serde_json::to_vec(&keyed).map_err(|e| Failure::Internal(e.to_string()))?;
        let key = Sha256::digest(&bytes).to_vec();
        if let Some(drawing) = self.cached(&key).await { return Ok(drawing); }
        let permit = self.permits.clone().acquire_owned().await.map_err(|_| Failure::Internal("The renderer is shut down.".into()))?;
        if let Some(drawing) = self.cached(&key).await { return Ok(drawing); }
        let (input, limit, active, peak) = (input.clone(), self.limit, self.active.clone(), self.peak.clone());
        self.drawn.fetch_add(1, Ordering::SeqCst);
        let drawing = Arc::new(tokio::task::spawn_blocking(move || {
            let _permit = permit;
            peak.fetch_max(active.fetch_add(1, Ordering::SeqCst) + 1, Ordering::SeqCst);
            let drawing = render_within(&input, Some(limit));
            active.fetch_sub(1, Ordering::SeqCst);
            drawing
        }).await
            .map_err(|e| Failure::Internal(format!("The task-tree renderer stopped: {e}")))??);
        let mut cache = self.cache.lock().await;
        cache.push_back((key, drawing.clone()));
        while cache.len() > self.capacity { cache.pop_front(); }
        Ok(drawing)
    }

    /// The most drawings that ran at the same time.
    pub fn peak(&self) -> usize { self.peak.load(Ordering::SeqCst) }

    /// Drawings started since the renderer was created; a cached drawing does not count.
    pub fn drawn(&self) -> usize { self.drawn.load(Ordering::SeqCst) }

    /// Drawings running now.
    pub fn active(&self) -> usize { self.active.load(Ordering::SeqCst) }
}
