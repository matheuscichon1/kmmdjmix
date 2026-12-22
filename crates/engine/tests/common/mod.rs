#![allow(dead_code)]
//! Test signals and measurements. Everything is interleaved stereo at 48 kHz.
use kmm_engine::{Deck, RenderMode};
use std::f64::consts::TAU;

pub const SR: u32 = 48_000;
pub const BLOCK: usize = 128;

pub fn sine(hz: f64, secs: f64) -> Vec<f32> {
    stereo(secs, |t| 0.5 * (TAU * hz * t).sin())
}

/// A short 1.5 kHz burst on every beat, the first one at `first_beat`.
pub fn clicks_from(bpm: f64, first_beat: f64, secs: f64) -> Vec<f32> {
    let period = 60.0 / bpm;
    stereo(secs, |t| {
        let since = (t - first_beat).rem_euclid(period);
        if t >= first_beat && since < 0.008 {
            0.8 * (TAU * 1500.0 * since).sin() * (-since * 500.0).exp()
        } else {
            0.0
        }
    })
}

pub fn clicks(bpm: f64, secs: f64) -> Vec<f32> {
    clicks_from(bpm, 0.1, secs)
}

fn stereo(secs: f64, f: impl Fn(f64) -> f64) -> Vec<f32> {
    (0..(secs * SR as f64) as usize)
        .flat_map(|i| {
            let x = f(i as f64 / SR as f64) as f32;
            [x, x]
        })
        .collect()
}

pub fn load(deck: &mut Deck, samples: &[f32]) {
    deck.begin_track(samples.len() / 2);
    for chunk in samples.chunks(SR as usize * 2) {
        deck.push_samples(chunk);
    }
    deck.finish_track();
}

pub fn deck_with(samples: &[f32], mode: RenderMode) -> Deck {
    let mut deck = Deck::new(SR, mode);
    load(&mut deck, samples);
    deck
}

pub fn play_for(deck: &mut Deck, secs: f64) -> Vec<f32> {
    let mut out = vec![0.0; (secs * SR as f64) as usize / BLOCK * BLOCK * 2];
    for block in out.chunks_mut(BLOCK * 2) {
        deck.render(block);
    }
    out
}

pub fn left(interleaved: &[f32]) -> Vec<f32> {
    interleaved.iter().step_by(2).copied().collect()
}

/// Frequency of a steady tone, from interpolated rising zero crossings.
/// Skips the first and last quarter so ramps do not count.
pub fn dominant_hz(interleaved: &[f32]) -> f64 {
    let x = left(interleaved);
    let x = &x[x.len() / 4..x.len() * 3 / 4];
    let crossings: Vec<f64> = (1..x.len())
        .filter(|&i| x[i - 1] < 0.0 && x[i] >= 0.0)
        .map(|i| i as f64 - x[i] as f64 / (x[i] - x[i - 1]) as f64)
        .collect();
    assert!(crossings.len() > 2, "no tone found");
    (crossings.len() - 1) as f64 * SR as f64 / (crossings[crossings.len() - 1] - crossings[0])
}

/// Energy centroid of each burst, in seconds.
pub fn click_times(interleaved: &[f32]) -> Vec<f64> {
    let x = left(interleaved);
    let reach = SR as usize / 50;
    let (mut times, mut i) = (Vec::new(), 0);
    while i < x.len() {
        if x[i].abs() < 0.12 {
            i += 1;
            continue;
        }
        let (from, to) = (i.saturating_sub(reach), (i + reach).min(x.len()));
        let (mut sum, mut weighted) = (0.0, 0.0);
        for (k, s) in x[from..to].iter().enumerate() {
            let e = (*s as f64).powi(2);
            sum += e;
            weighted += e * (from + k) as f64;
        }
        times.push(weighted / sum / SR as f64);
        i = to + reach;
    }
    times
}

pub fn rms(x: &[f32]) -> f64 {
    (x.iter().map(|s| (*s as f64).powi(2)).sum::<f64>() / x.len() as f64).sqrt()
}

pub fn max_step(interleaved: &[f32]) -> f32 {
    left(interleaved)
        .windows(2)
        .map(|w| (w[1] - w[0]).abs())
        .fold(0.0, f32::max)
}
