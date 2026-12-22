//! Reads a track: tempo, beats, key and loudness.

use std::f64::consts::TAU;
use timestretch_analysis::beat::{detect_beats, BeatGrid};
use timestretch_analysis::key::detect_key;
use timestretch_analysis::loudness::measure_loudness;
use timestretch_analysis::rigid_grid::refine_grid_rigid;
use timestretch_analysis::KeyMode;

mod follow;
mod wasm;

pub use follow::follow;

/// What the track sounds like. `None` means it could not be told.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Analysis {
    pub bpm: Option<f64>,
    /// Seconds of the first bar line in the track.
    pub first_beat: f64,
    /// False when the tempo wanders, so one BPM cannot describe the track.
    pub steady: bool,
    /// 0 to 11 are the major keys from C up, 12 to 23 the minor ones.
    pub key: Option<u8>,
    /// How far the key is ahead of the next best guess, from 0 to 1.
    pub key_confidence: f64,
    pub lufs: Option<f64>,
    /// dBTP.
    pub true_peak: f64,
}

/// How far a beat may be from an even grid and still count as on it.
const ON_GRID_SECONDS: f64 = 0.035;
/// Share of beats that must be on the grid for the tempo to be steady.
const STEADY_SHARE: f64 = 0.6;
const BEATS_PER_BAR: f64 = 4.0;

/// Reads 32-bit interleaved stereo.
pub fn analyse(interleaved: &[f32], sample_rate: u32) -> Analysis {
    if sample_rate == 0 || interleaved.iter().any(|x| !x.is_finite()) {
        return Analysis::default();
    }
    let mut analysis = Analysis::default();

    // Silence has no loudness, and nothing else worth reading.
    let Some(loudness) = measure_loudness(interleaved, 2, sample_rate) else {
        return analysis;
    };
    analysis.lufs = Some(loudness.integrated_lufs);
    analysis.true_peak = loudness.true_peak_dbtp;

    // Rhythm and key live well below 12 kHz, and half the samples take half the time.
    let step = if sample_rate >= 44_100 { 2 } else { 1 };
    let sample_rate = sample_rate / step as u32;
    let middle: Vec<f32> = interleaved
        .chunks_exact(2 * step)
        .map(|frames| frames.iter().sum::<f32>() / frames.len() as f32)
        .collect();

    if let Some(key) = detect_key(&middle, sample_rate) {
        let mode = if key.mode == KeyMode::Minor { 12 } else { 0 };
        analysis.key = Some(key.root + mode);
        analysis.key_confidence = key.confidence as f64;
    }

    let tracked = detect_beats(&middle, sample_rate);
    let beats = tracked.beats.clone();
    let (grid, _) = refine_grid_rigid(&middle, sample_rate, tracked);
    if grid.bpm > 0.0 {
        let first = first_bar(&grid, sample_rate);
        analysis.bpm = Some(grid.bpm);
        analysis.first_beat = first;
        analysis.steady = share_on_grid(&beats, sample_rate, grid.bpm) >= STEADY_SHARE;
        if !analysis.steady {
            // An even grid is fitted to the whole track, so its start can be anywhere.
            if let Some(beats) = follow(interleaved, sample_rate * step as u32, grid.bpm) {
                analysis.first_beat = beats[0];
            }
        }
    }
    analysis
}

/// The earliest bar line in the track, in seconds.
fn first_bar(grid: &BeatGrid, sample_rate: u32) -> f64 {
    let bar = BEATS_PER_BAR * 60.0 / grid.bpm;
    let known = grid
        .downbeat_positions()
        .first()
        .or(grid.beats.first())
        .map_or(0.0, |at| at / sample_rate as f64);
    known.rem_euclid(bar)
}

/// Share of the tracked beats that keep an even pace. Only the pace matters:
/// the tracker may follow the hats, half a beat away from the kicks.
fn share_on_grid(beats: &[f64], sample_rate: u32, bpm: f64) -> f64 {
    let beat = 60.0 / bpm;
    let phases: Vec<f64> = beats
        .iter()
        .map(|at| at / sample_rate as f64 / beat * TAU)
        .collect();
    let (sin, cos) = phases
        .iter()
        .fold((0.0, 0.0), |(sin, cos), p| (sin + p.sin(), cos + p.cos()));
    let usual = sin.atan2(cos);
    let on_grid = phases.iter().filter(|&&phase| {
        let off = (phase - usual).rem_euclid(TAU);
        off.min(TAU - off) / TAU * beat <= ON_GRID_SECONDS
    });
    on_grid.count() as f64 / beats.len().max(1) as f64
}
