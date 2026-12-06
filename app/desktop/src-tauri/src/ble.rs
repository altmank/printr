//! Native BLE for the P1L (docs/protocol.md). The JS `Transport` calls these commands; events go out as
//! `ble://found`, `ble://scan-done`, `ble://notify`, `ble://disconnected`.
//!
//! Writes mirror python/p1l/ble.py: one awaited WinRT WriteWithoutResponse per chunk. The core Printer normally
//! does chunking and the 12 ms pacing (`ble_write`); `ble_write_job` replays a whole schedule in Rust for
//! experiments. Every write, status frame, connect and disconnect is traced in core's TraceEvent shape
//! (app/core/src/transport/tracing.ts) so a Rust session can be diffed against Python's.
//!
//! Errors are strings prefixed with a code the JS side maps to PlatformError:
//! `bluetooth-unavailable:`, `device-not-found:`, `connect-failed:`, `disconnected:`, `write-failed:`.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use btleplug::api::{
    Central, CentralEvent, CentralState, Characteristic, Manager as _, Peripheral as _, ScanFilter, WriteType,
};
use btleplug::platform::{Adapter, Manager, Peripheral};
use futures::StreamExt;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager as _, State};
use tokio::sync::Mutex;
use tokio::task::JoinHandle;
use uuid::Uuid;

const WRITE_CHAR: Uuid = Uuid::from_u128(0x0000ae01_0000_1000_8000_00805f9b34fb);
const NOTIFY_CHAR: Uuid = Uuid::from_u128(0x0000ae02_0000_1000_8000_00805f9b34fb);
const NAME_PREFIX: &str = "P1L";

/// `PRINTR_BLE_DRY=1`: no radio. Scan finds one fake printer, connect fakes MTU 248, writes take ~2 ms (WinRT's
/// measured 1.5–3 ms) and are traced but never sent. For schedule checks against Python's trace without a label.
fn dry() -> bool {
    std::env::var("PRINTR_BLE_DRY").is_ok_and(|v| v == "1")
}
const DRY_ID: &str = "dr:y0:00:00:00:01";

#[derive(Default)]
pub struct Ble {
    inner: Arc<Mutex<Inner>>,
    trace: Arc<std::sync::Mutex<Trace>>,
    dry_connected: std::sync::Mutex<bool>,
}

#[derive(Default)]
struct Inner {
    adapter: Option<Adapter>,
    scan: Option<JoinHandle<()>>,
    link: Option<Link>,
}

struct Link {
    peripheral: Peripheral,
    write: Characteristic,
    /// Set before an explicit disconnect so the watcher doesn't report it as a dropped link.
    explicit: Arc<AtomicBool>,
    tasks: Vec<JoinHandle<()>>,
}

#[derive(Default)]
struct Trace {
    origin: Option<Instant>,
    events: Vec<serde_json::Value>,
}

impl Trace {
    fn ms(&mut self, at: Instant) -> f64 {
        let origin = *self.origin.get_or_insert(at);
        at.saturating_duration_since(origin).as_secs_f64() * 1000.0
    }
    fn push(&mut self, event: serde_json::Value) {
        // A session is a few hundred events; cap it so a long-running app can't grow without bound.
        if self.events.len() >= 20_000 {
            self.events.drain(..10_000);
        }
        self.events.push(event);
    }
}

#[derive(Clone, Serialize)]
struct Found {
    id: String,
    name: String,
    rssi: Option<i16>,
}

#[derive(Serialize)]
pub struct ConnectInfo {
    id: String,
    name: String,
    mtu: u16,
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

async fn adapter(inner: &mut Inner) -> Result<Adapter, String> {
    if let Some(a) = &inner.adapter {
        return Ok(a.clone());
    }
    let manager = Manager::new().await.map_err(|e| format!("bluetooth-unavailable: {e}"))?;
    let adapter = manager
        .adapters()
        .await
        .map_err(|e| format!("bluetooth-unavailable: {e}"))?
        .into_iter()
        .next()
        .ok_or_else(|| "bluetooth-unavailable: no Bluetooth adapter".to_string())?;
    inner.adapter = Some(adapter.clone());
    Ok(adapter)
}

/// The id we hand to JS: the peripheral id as btleplug prints it (the BLE address on Windows and Linux).
fn id_of(p: &Peripheral) -> String {
    p.id().to_string()
}

async fn found(p: &Peripheral) -> Option<Found> {
    let props = p.properties().await.ok().flatten()?;
    let name = props.local_name?;
    name.starts_with(NAME_PREFIX).then(|| Found { id: id_of(p), name, rssi: props.rssi })
}

/// "ready" | "off" | "unsupported".
#[tauri::command]
pub async fn ble_availability(ble: State<'_, Ble>) -> Result<String, String> {
    if dry() {
        return Ok("ready".into());
    }
    let mut inner = ble.inner.lock().await;
    let Ok(adapter) = adapter(&mut inner).await else { return Ok("unsupported".into()) };
    Ok(match adapter.adapter_state().await {
        Ok(CentralState::PoweredOff) => "off",
        _ => "ready",
    }
    .into())
}

/// Active scan (WinRT watcher in Active mode) for names starting with "P1L". Emits `ble://found` for each
/// sighting (JS merges duplicates) and `ble://scan-done` at the end.
#[tauri::command]
pub async fn ble_scan_start(app: AppHandle, ble: State<'_, Ble>, timeout_ms: Option<u64>) -> Result<(), String> {
    if dry() {
        let _ = app.emit("ble://found", Found { id: DRY_ID.into(), name: "P1L-DRY(BLE)".into(), rssi: Some(-50) });
        let _ = app.emit("ble://scan-done", ());
        return Ok(());
    }
    let mut inner = ble.inner.lock().await;
    if let Some(old) = inner.scan.take() {
        old.abort();
    }
    let adapter = adapter(&mut inner).await?;
    let mut events = adapter.events().await.map_err(|e| format!("bluetooth-unavailable: {e}"))?;
    adapter.start_scan(ScanFilter::default()).await.map_err(|e| format!("bluetooth-unavailable: {e}"))?;
    // Report printers the adapter already saw, so a re-scan lists them at once.
    for p in adapter.peripherals().await.unwrap_or_default() {
        if let Some(f) = found(&p).await {
            let _ = app.emit("ble://found", f);
        }
    }
    let deadline = tokio::time::Instant::now() + Duration::from_millis(timeout_ms.unwrap_or(15_000));
    let task_adapter = adapter.clone();
    inner.scan = Some(tokio::spawn(async move {
        loop {
            let event = tokio::select! {
                e = events.next() => e,
                _ = tokio::time::sleep_until(deadline) => None,
            };
            let Some(event) = event else { break };
            let id = match event {
                CentralEvent::DeviceDiscovered(id) | CentralEvent::DeviceUpdated(id) => id,
                CentralEvent::RssiUpdate { id, .. } => id,
                _ => continue,
            };
            if let Ok(p) = task_adapter.peripheral(&id).await {
                if let Some(f) = found(&p).await {
                    let _ = app.emit("ble://found", f);
                }
            }
        }
        let _ = task_adapter.stop_scan().await;
        let _ = app.emit("ble://scan-done", ());
    }));
    Ok(())
}

#[tauri::command]
pub async fn ble_scan_stop(app: AppHandle, ble: State<'_, Ble>) -> Result<(), String> {
    let mut inner = ble.inner.lock().await;
    if let Some(task) = inner.scan.take() {
        task.abort();
        if let Some(a) = &inner.adapter {
            let _ = a.stop_scan().await;
        }
        let _ = app.emit("ble://scan-done", ());
    }
    Ok(())
}

/// Find a peripheral by id: one the adapter already knows; on Windows straight from the address (no scan
/// needed for a printer we used before); else a short scan.
async fn find(adapter: &Adapter, id: &str, timeout: Duration) -> Result<Peripheral, String> {
    let known = |ps: Vec<Peripheral>| ps.into_iter().find(|p| id_of(p).eq_ignore_ascii_case(id));
    if let Some(p) = known(adapter.peripherals().await.unwrap_or_default()) {
        return Ok(p);
    }
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    if let Ok(addr) = id.parse::<btleplug::api::BDAddr>() {
        if let Ok(p) = adapter.add_peripheral(&btleplug::platform::PeripheralId::from(addr)).await {
            return Ok(p);
        }
    }
    adapter.start_scan(ScanFilter::default()).await.map_err(|e| format!("bluetooth-unavailable: {e}"))?;
    let started = Instant::now();
    let result = loop {
        if let Some(p) = known(adapter.peripherals().await.unwrap_or_default()) {
            break Ok(p);
        }
        if started.elapsed() > timeout {
            break Err(format!("device-not-found: {id} not seen in {} s", timeout.as_secs()));
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    };
    let _ = adapter.stop_scan().await;
    result
}

/// Connect, discover, subscribe to ae02 before any write (like python/p1l/ble.py). Replaces any current link.
#[tauri::command]
pub async fn ble_connect(
    app: AppHandle,
    ble: State<'_, Ble>,
    id: String,
    timeout_ms: Option<u64>,
) -> Result<ConnectInfo, String> {
    if dry() {
        let mut inner = ble.inner.lock().await;
        inner.link = None;
        *ble.dry_connected.lock().unwrap() = true;
        let mut t = ble.trace.lock().unwrap();
        let ms = t.ms(Instant::now());
        t.push(serde_json::json!({ "kind": "connect", "t": ms }));
        return Ok(ConnectInfo { id, name: "P1L-DRY(BLE)".into(), mtu: 248 });
    }
    let mut inner = ble.inner.lock().await;
    if let Some(old) = inner.link.take() {
        drop_link(old, &ble.trace).await;
    }
    let adapter = adapter(&mut inner).await?;
    let timeout = Duration::from_millis(timeout_ms.unwrap_or(15_000));
    let peripheral = find(&adapter, &id, timeout).await?;

    let fail = |stage: &str, e: btleplug::Error| format!("connect-failed: {stage}: {e}");
    if !peripheral.is_connected().await.unwrap_or(false) {
        peripheral.connect_with_timeout(timeout).await.map_err(|e| fail("connect", e))?;
    }
    let setup = async {
        peripheral.discover_services_with_timeout(timeout).await.map_err(|e| fail("discover", e))?;
        let chars = peripheral.characteristics();
        let write = chars.iter().find(|c| c.uuid == WRITE_CHAR).cloned();
        let notify = chars.iter().find(|c| c.uuid == NOTIFY_CHAR).cloned();
        let (Some(write), Some(notify)) = (write, notify) else {
            return Err("connect-failed: not a P1L (no ae01/ae02)".to_string());
        };
        let notifications = peripheral.notifications().await.map_err(|e| fail("notifications", e))?;
        peripheral.subscribe(&notify).await.map_err(|e| fail("subscribe", e))?;
        Ok((write, notifications))
    };
    let (write, mut notifications) = match setup.await {
        Ok(v) => v,
        Err(e) => {
            let _ = peripheral.disconnect().await;
            return Err(e);
        }
    };

    let name = peripheral.properties().await.ok().flatten().and_then(|p| p.local_name).unwrap_or_default();
    let mtu = peripheral.mtu();
    let explicit = Arc::new(AtomicBool::new(false));
    {
        // Radio facts for the job log: which device and characteristic the job goes to, and the negotiated MTU.
        let mut t = ble.trace.lock().unwrap();
        let ms = t.ms(Instant::now());
        t.push(serde_json::json!({
            "kind": "connect", "t": ms, "address": peripheral.address().to_string(), "name": name, "mtu": mtu,
            "writeChar": { "service": write.service_uuid.to_string(), "uuid": write.uuid.to_string(),
                           "properties": format!("{:?}", write.properties) },
            "writeType": "WithoutResponse",
        }));
    }

    let notify_task = {
        let (app, trace) = (app.clone(), ble.trace.clone());
        tokio::spawn(async move {
            while let Some(n) = notifications.next().await {
                if n.uuid != NOTIFY_CHAR {
                    continue;
                }
                {
                    let mut t = trace.lock().unwrap();
                    let ms = t.ms(Instant::now());
                    t.push(serde_json::json!({ "kind": "status", "t": ms, "raw": hex(&n.value) }));
                }
                let _ = app.emit("ble://notify", n.value);
            }
        })
    };
    let watch_task = {
        let (app, trace, explicit, pid, id) = (app.clone(), ble.trace.clone(), explicit.clone(), peripheral.id(), id.clone());
        let mut events = adapter.events().await.map_err(|e| format!("connect-failed: events: {e}"))?;
        tokio::spawn(async move {
            while let Some(e) = events.next().await {
                if matches!(e, CentralEvent::DeviceDisconnected(ref d) if *d == pid) {
                    if !explicit.load(Ordering::SeqCst) {
                        {
                            let mut t = trace.lock().unwrap();
                            let ms = t.ms(Instant::now());
                            t.push(serde_json::json!({ "kind": "disconnect", "t": ms, "by": "link" }));
                        }
                        let _ = app.emit("ble://disconnected", id.clone());
                    }
                    break;
                }
            }
        })
    };

    inner.link = Some(Link {
        peripheral,
        write,
        explicit,
        tasks: vec![notify_task, watch_task],
    });
    Ok(ConnectInfo { id, name, mtu })
}

async fn drop_link(link: Link, trace: &std::sync::Mutex<Trace>) {
    link.explicit.store(true, Ordering::SeqCst);
    for t in &link.tasks {
        t.abort();
    }
    let _ = link.peripheral.disconnect().await;
    let mut t = trace.lock().unwrap();
    let ms = t.ms(Instant::now());
    t.push(serde_json::json!({ "kind": "disconnect", "t": ms, "by": "us" }));
}

/// Where writes go: the live link, or nowhere (dry mode).
type Target = Option<(Peripheral, Characteristic)>;

async fn current(ble: &Ble) -> Result<Target, String> {
    if dry() {
        return if *ble.dry_connected.lock().unwrap() { Ok(None) } else { Err("disconnected: not connected".into()) };
    }
    let inner = ble.inner.lock().await;
    let link = inner.link.as_ref().ok_or_else(|| "disconnected: not connected".to_string())?;
    Ok(Some((link.peripheral.clone(), link.write.clone())))
}

/// Wait `d` with ~1 ms accuracy. tokio's timer rounds up to the ~15.6 ms Windows tick (12 ms → 15.6–31 ms gaps);
/// std's sleep uses a high-resolution waitable timer. Runs via block_in_place so the async worker is handed off
/// (Tauri's runtime is multi-threaded). Python's schedule, the one proven to feed: write, then sleep 12 ms.
fn precise_sleep(d: Duration) {
    if d.is_zero() {
        return;
    }
    tokio::task::block_in_place(|| std::thread::sleep(d));
}

async fn write_traced(trace: &std::sync::Mutex<Trace>, target: &Target, data: &[u8]) -> Result<(), String> {
    let start = Instant::now();
    let result = match target {
        Some((p, c)) => p.write(c, data, WriteType::WithoutResponse).await,
        None => {
            // std's sleep uses a high-resolution timer on Windows; tokio's rounds up to the ~15.6 ms tick, which
            // would make dry writes far slower than real WinRT writes (1.5–3 ms).
            std::thread::sleep(Duration::from_micros(2000));
            Ok(())
        }
    };
    let end = Instant::now();
    {
        let mut t = trace.lock().unwrap();
        let (s, e) = (t.ms(start), t.ms(end));
        t.push(serde_json::json!({ "kind": "write", "start": s, "end": e, "len": data.len(), "hex": hex(data) }));
    }
    result.map_err(|e| format!("write-failed: {e}"))
}

/// One chunk (≤ MTU − 3) to ae01, write-without-response, awaited.
#[tauri::command]
pub async fn ble_write(ble: State<'_, Ble>, data: Vec<u8>) -> Result<(), String> {
    let target = current(&ble).await?;
    write_traced(&ble.trace, &target, &data).await
}

/// Replay a whole job in Rust: each packet chunked separately to `max_chunk`, then optionally disconnect
/// `disconnect_after_ms` later. Pacing:
/// - without `at`: `gap_ms` after every write completes (python/p1l/ble.py: awaited write, then sleep);
/// - with `at` (core's planJob schedule, ms after the first write's start, one entry per chunk): chunk i starts at
///   max(t0 + at[i], end of chunk i-1) and `gap_ms` is ignored. A length mismatch is rejected before any write.
#[tauri::command]
pub async fn ble_write_job(
    app: AppHandle,
    ble: State<'_, Ble>,
    packets: Vec<Vec<u8>>,
    max_chunk: usize,
    gap_ms: u64,
    at: Option<Vec<f64>>,
    info: Option<serde_json::Value>,
    disconnect_after_ms: Option<u64>,
) -> Result<(), String> {
    let max_chunk = max_chunk.max(1);
    let chunks = chunk_count(&packets, max_chunk);
    let job_meta = serde_json::json!({
        "maxChunk": max_chunk, "gapMs": gap_ms, "chunks": chunks, "at": at.clone(),
        "bytes": packets.iter().map(|p| p.len()).sum::<usize>(),
        "packetLens": packets.iter().map(|p| p.len()).collect::<Vec<_>>(),
        "info": info,
    });
    let pace = Pace::new(Duration::from_millis(gap_ms), at, chunks)?;
    let target = current(&ble).await?;
    let result = stream_job(&ble, &target, &packets, max_chunk, &pace).await;
    log_job_later(app, ble.trace.clone(), job_meta, result.clone().err());
    result?;
    if let Some(ms) = disconnect_after_ms {
        tokio::time::sleep(Duration::from_millis(ms)).await;
        disconnect(&ble).await;
    }
    Ok(())
}

async fn stream_job(ble: &Ble, target: &Target, packets: &[Vec<u8>], max_chunk: usize, pace: &Pace) -> Result<(), String> {
    let mut t0: Option<Instant> = None;
    let mut prev_end: Option<Instant> = None;
    let mut i = 0usize;
    for packet in packets {
        for chunk in packet.chunks(max_chunk) {
            if let (Some(t0), Some(prev_end)) = (t0, prev_end) {
                precise_sleep_until(pace.start(i, t0, prev_end));
            }
            t0.get_or_insert_with(Instant::now);
            write_traced(&ble.trace, target, chunk).await?;
            prev_end = Some(Instant::now());
            i += 1;
        }
    }
    Ok(())
}

/// Every job's wire log goes to `<app data>/logs/jobs/<unix ms>.trace.json` (last 20 kept), written 8 s after the
/// job so the printer's busy frames are in it: the session from the last connect (link age, every write with hex
/// and times, every ae02 frame, disconnects) plus the job's schedule. Real prints can then be diagnosed without a
/// debugger attached.
fn log_job_later(app: AppHandle, trace: Arc<std::sync::Mutex<Trace>>, meta: serde_json::Value, error: Option<String>) {
    let wall = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0) as u64;
    // Written at once (so a killed or crashed app still leaves the job), then again with the busy frames.
    write_job_log(&app, &trace, &meta, &error, wall);
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(8)).await;
        write_job_log(&app, &trace, &meta, &error, wall);
    });
}

fn write_job_log(app: &AppHandle, trace: &std::sync::Mutex<Trace>, meta: &serde_json::Value, error: &Option<String>, wall: u64) {
    let events = {
        let t = trace.lock().unwrap();
        let from = t.events.iter().rposition(|e| e["kind"] == "connect").unwrap_or(0);
        t.events[from..].to_vec()
    };
    let commit = std::env::current_exe().ok()
        .and_then(|p| std::fs::read_to_string(p.with_file_name("build-commit.txt")).ok())
        .map(|s| s.trim().to_string());
    let doc = serde_json::json!({
        "source": "printr-desktop", "version": app.package_info().version.to_string(), "commit": commit,
        "wallMs": wall, "job": meta, "error": error, "events": events,
    });
    let Ok(dir) = app.path().app_data_dir().map(|d| d.join("logs").join("jobs")) else { return };
    if std::fs::create_dir_all(&dir).is_err() { return; }
    let _ = std::fs::write(dir.join(format!("{wall}.trace.json")), serde_json::to_vec_pretty(&doc).unwrap_or_default());
    if let Ok(rd) = std::fs::read_dir(&dir) {
        let mut files: Vec<_> = rd.filter_map(|e| e.ok()).map(|e| e.path()).filter(|p| p.to_string_lossy().ends_with(".trace.json")).collect();
        files.sort();
        let excess = files.len().saturating_sub(20);
        for f in files.into_iter().take(excess) { let _ = std::fs::remove_file(f); }
    }
}

fn chunk_count(packets: &[Vec<u8>], max_chunk: usize) -> usize {
    packets.iter().map(|p| p.len().div_ceil(max_chunk)).sum()
}

#[derive(Debug, Clone)]
enum Pace {
    Gap(Duration),
    At(Vec<Duration>),
}

impl Pace {
    fn new(gap: Duration, at: Option<Vec<f64>>, chunks: usize) -> Result<Self, String> {
        match at {
            None => Ok(Pace::Gap(gap)),
            Some(at) => {
                if at.len() != chunks {
                    return Err(format!("bad-schedule: at has {} entries for {} chunks", at.len(), chunks));
                }
                if let Some(bad) = at.iter().find(|v| !v.is_finite() || **v < 0.0) {
                    return Err(format!("bad-schedule: at entry {bad}"));
                }
                Ok(Pace::At(at.iter().map(|ms| Duration::from_secs_f64(ms / 1000.0)).collect()))
            }
        }
    }

    /// Earliest start of chunk `i` (i >= 1): never before the previous write finished.
    fn start(&self, i: usize, t0: Instant, prev_end: Instant) -> Instant {
        match self {
            Pace::Gap(gap) => prev_end + *gap,
            Pace::At(at) => prev_end.max(t0 + at[i]),
        }
    }
}

fn precise_sleep_until(deadline: Instant) {
    precise_sleep(deadline.saturating_duration_since(Instant::now()));
}

#[tauri::command]
pub async fn ble_disconnect(ble: State<'_, Ble>) -> Result<(), String> {
    disconnect(&ble).await;
    Ok(())
}

async fn disconnect(ble: &Ble) {
    if std::mem::take(&mut *ble.dry_connected.lock().unwrap()) {
        let mut t = ble.trace.lock().unwrap();
        let ms = t.ms(Instant::now());
        t.push(serde_json::json!({ "kind": "disconnect", "t": ms, "by": "us" }));
        return;
    }
    let link = ble.inner.lock().await.link.take();
    if let Some(link) = link {
        drop_link(link, &ble.trace).await;
    }
}

/// The trace since the last reset (core TraceEvent shape, ms from the first event). `reset` starts a new one.
#[tauri::command]
pub fn ble_trace(ble: State<'_, Ble>, reset: Option<bool>) -> Vec<serde_json::Value> {
    let mut t = ble.trace.lock().unwrap();
    let events = t.events.clone();
    if reset.unwrap_or(false) {
        *t = Trace::default();
    }
    events
}

#[cfg(test)]
mod pace_tests {
    use super::*;

    #[test]
    fn gap_without_schedule() {
        let p = Pace::new(Duration::from_millis(12), None, 3).unwrap();
        let t0 = Instant::now();
        let end = t0 + Duration::from_millis(3);
        assert_eq!(p.start(1, t0, end), end + Duration::from_millis(12));
    }

    #[test]
    fn schedule_but_never_before_previous_end() {
        let p = Pace::new(Duration::from_millis(12), Some(vec![0.0, 20.0, 25.0]), 3).unwrap();
        let t0 = Instant::now();
        assert_eq!(p.start(1, t0, t0 + Duration::from_millis(5)), t0 + Duration::from_millis(20));
        assert_eq!(p.start(2, t0, t0 + Duration::from_millis(30)), t0 + Duration::from_millis(30));
    }

    #[test]
    fn schedule_length_must_match() {
        assert!(Pace::new(Duration::from_millis(12), Some(vec![0.0, 1.0]), 3).unwrap_err().starts_with("bad-schedule"));
        assert!(Pace::new(Duration::from_millis(12), Some(vec![0.0, -1.0]), 2).is_err());
        assert_eq!(chunk_count(&[vec![0; 8], vec![0; 8], vec![0; 5644]], 245), 26);
    }
}
