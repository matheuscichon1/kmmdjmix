//! Follows the beat of a track whose tempo wanders.

use rustfft::{num_complex::Complex, FftPlanner};
use std::f64::consts::TAU;

const WINDOW: usize = 512;
const FRAMES_PER_SECOND: f64 = 400.0;
/// How far the tempo may be from the one given.
const MOST_DRIFT: f64 = 0.03;
/// Tempo steps, in frames per beat.
const STEP: f64 = 0.25;
/// What a change of tempo by one step costs, against an onset that scores about 1.
const CHANGE_COST: f32 = 1.2;
/// Onsets are measured against the seconds around them.
const AROUND_SECONDS: f64 = 1.5;
const FEWEST_BEATS: usize = 32;
/// How much louder than usual onsets are on the beats found, for them to be believed.
const CLEAR: f32 = 0.45;
const KICK_HZ: f64 = 2_000.0;
/// Beats to each side that smooth the path.
const SMOOTH: usize = 8;
const BAR: usize = 4;

struct Frames {
    /// How much new sound each frame brings.
    onsets: Vec<f32>,
    /// The same for the body of kicks and snares, without the hats.
    kicks: Vec<f32>,
    /// Coarse spectrum, a row per frame.
    colour: Vec<[f32; COLOURS]>,
    hop: f64,
}
const COLOURS: usize = 24;

/// Seconds of each beat, from a bar line on. `None` when no beat is clear near `bpm`.
/// Reads 32-bit interleaved stereo.
pub fn follow(interleaved: &[f32], sample_rate: u32, bpm: f64) -> Option<Vec<f64>> {
    if sample_rate == 0
        || !(30.0..=400.0).contains(&bpm)
        || interleaved.iter().any(|x| !x.is_finite())
    {
        return None;
    }
    let step = if sample_rate >= 44_100 { 2 } else { 1 };
    let rate = sample_rate as f64 / step as f64;
    let sound: Vec<f32> = interleaved
        .chunks_exact(2 * step)
        .map(|frames| frames.iter().sum::<f32>() / frames.len() as f32)
        .collect();
    let frames = listen(&sound, rate)?;
    let beat = 60.0 / bpm * rate / frames.hop;
    let path = smooth(&find_path(&spread(&level(&frames.onsets)), beat)?);
    let beats = on_kicks(path, &frames, beat);
    let from = bar_line(&beats, &frames.colour);
    let middle = WINDOW as f64 / 2.0;
    let end = sound.len() as f64 / rate;
    Some(
        beats[from..]
            .iter()
            .map(|at| (at * frames.hop + middle) / rate)
            .filter(|&at| at < end)
            .collect(),
    )
}

fn listen(sound: &[f32], rate: f64) -> Option<Frames> {
    let hop = rate / FRAMES_PER_SECOND;
    let count = (sound.len().checked_sub(WINDOW)? as f64 / hop) as usize;
    let fft = FftPlanner::new().plan_fft_forward(WINDOW);
    let shape: Vec<f32> = (0..WINDOW)
        .map(|i| (0.5 - 0.5 * (TAU * i as f64 / WINDOW as f64).cos()) as f32)
        .collect();
    let bins = WINDOW / 2;
    let kick_bins = (KICK_HZ / rate * WINDOW as f64) as usize;
    let mut buffer = vec![Complex::default(); WINDOW];
    let mut scratch = vec![Complex::default(); fft.get_inplace_scratch_len()];
    let (mut old, mut old_log) = (vec![0.0f32; bins], vec![0.0f32; bins]);
    let mut frames = Frames {
        onsets: Vec::with_capacity(count),
        kicks: Vec::with_capacity(count),
        colour: Vec::with_capacity(count),
        hop,
    };
    for i in 0..count {
        let from = (i as f64 * hop) as usize;
        for ((to, x), w) in buffer.iter_mut().zip(&sound[from..]).zip(&shape) {
            *to = Complex::new(x * w, 0.0);
        }
        fft.process_with_scratch(&mut buffer, &mut scratch);
        let (mut onset, mut kick, mut colour) = (0.0, 0.0, [0.0; COLOURS]);
        for bin in 1..bins {
            let now = buffer[bin].norm();
            let log = (2.0 * now).ln_1p();
            onset += (log - old_log[bin]).max(0.0);
            if bin <= kick_bins {
                kick += (now - old[bin]).max(0.0);
            }
            // Narrow bands below, wide ones above.
            let band = (bin as f32 / bins as f32).sqrt() * COLOURS as f32;
            colour[(band as usize).min(COLOURS - 1)] += log;
            old[bin] = now;
            old_log[bin] = log;
        }
        frames.onsets.push(onset);
        frames.kicks.push(kick);
        frames.colour.push(colour);
    }
    Some(frames)
}

/// Makes quiet and loud parts count alike.
fn level(onsets: &[f32]) -> Vec<f32> {
    let around = (AROUND_SECONDS * FRAMES_PER_SECOND) as usize;
    let mut sums = vec![(0.0f64, 0.0f64)];
    for &x in onsets {
        let (sum, squares) = sums[sums.len() - 1];
        sums.push((sum + x as f64, squares + (x * x) as f64));
    }
    (0..onsets.len())
        .map(|i| {
            let (from, to) = (i.saturating_sub(around), (i + around).min(onsets.len()));
            let count = (to - from) as f64;
            let mean = (sums[to].0 - sums[from].0) / count;
            let power = ((sums[to].1 - sums[from].1) / count).sqrt();
            ((onsets[i] as f64 - mean) / (power + 1e-3)).clamp(0.0, 4.0) as f32
        })
        .collect()
}

/// Lets a beat that is a few milliseconds away count too.
fn spread(onsets: &[f32]) -> Vec<f32> {
    const REACH: isize = 12;
    let weights: Vec<f32> = (-REACH..=REACH)
        .map(|n| (-0.5 * (n as f32 / 4.0).powi(2)).exp())
        .collect();
    let total: f32 = weights.iter().sum();
    (0..onsets.len() as isize)
        .map(|i| {
            let near = (-REACH..=REACH).zip(&weights);
            near.filter_map(|(n, w)| Some(onsets.get(usize::try_from(i + n).ok()?)? * w))
                .sum::<f32>()
                / total
        })
        .collect()
}

/// The most likely beats, as frames. The path is how late each beat is against an
/// even count, and may only change speed little by little, so it cannot skip.
fn find_path(onsets: &[f32], beat: f64) -> Option<Vec<f64>> {
    let count = (onsets.len() as f64 / beat) as usize;
    if count < FEWEST_BEATS {
        return None;
    }
    let places = beat.round() as usize;
    let reach = (beat * MOST_DRIFT / STEP).ceil() as i32;
    let speeds: Vec<f64> = (-reach..=reach).map(|n| n as f64 * STEP).collect();
    // Speeds are fractions of a frame, so the moves of whole frames even out.
    let moved = |k: usize, speed: f64| {
        ((k + 1) as f64 * speed).floor() as i32 - (k as f64 * speed).floor() as i32
    };
    let width = speeds.len();
    let mut score = vec![0.0f32; places * width];
    let mut next = score.clone();
    let mut came_from = vec![0i8; count * places * width];
    for k in 0..count {
        let start = k as f64 * beat;
        for place in 0..places {
            let heard = onsets
                .get((start + place as f64) as usize)
                .copied()
                .unwrap_or(0.0);
            for s in 0..width {
                score[place * width + s] += heard;
            }
        }
        if k + 1 == count {
            break;
        }
        for place in 0..places {
            for (s, &speed) in speeds.iter().enumerate() {
                let (mut best, mut turn) = (score[place * width + s], 0i8);
                for n in [-1i8, 1] {
                    let Some(from) = s
                        .checked_add_signed(n as isize)
                        .filter(|&from| from < width)
                    else {
                        continue;
                    };
                    let other = score[place * width + from] - CHANGE_COST;
                    if other > best {
                        (best, turn) = (other, n);
                    }
                }
                let to = (place as i32 + moved(k, speed)).rem_euclid(places as i32) as usize;
                next[to * width + s] = best;
                came_from[(k + 1) * places * width + to * width + s] = turn;
            }
        }
        std::mem::swap(&mut score, &mut next);
    }

    let (end, &best) = score.iter().enumerate().max_by(|a, b| a.1.total_cmp(b.1))?;
    let usual = onsets.iter().sum::<f32>() / onsets.len() as f32;
    if best / count as f32 - usual < CLEAR {
        return None;
    }
    let (mut place, mut s) = ((end / width) as i32, end % width);
    let mut path = vec![0.0; count];
    for k in (0..count).rev() {
        path[k] = k as f64 * beat + place as f64;
        if k == 0 {
            break;
        }
        let at = place.rem_euclid(places as i32) as usize;
        let turn = came_from[k * places * width + at * width + s];
        place -= moved(k - 1, speeds[s]);
        s = s.checked_add_signed(turn as isize)?;
    }
    Some(path)
}

/// Fits a line to the beats around each one.
fn smooth(path: &[f64]) -> Vec<f64> {
    (0..path.len())
        .map(|i| {
            let (from, to) = (i.saturating_sub(SMOOTH), (i + SMOOTH + 1).min(path.len()));
            let count = (to - from) as f64;
            let middle = (from + to - 1) as f64 / 2.0;
            let mean = path[from..to].iter().sum::<f64>() / count;
            let (mut rise, mut run) = (0.0, 0.0);
            for (n, at) in path[from..to].iter().enumerate() {
                let x = (from + n) as f64 - middle;
                rise += x * (at - mean);
                run += x * x;
            }
            mean + (i as f64 - middle) * rise / run
        })
        .collect()
}

/// Loud hats can lead the path to the off-beats. Moves it back to the kicks.
fn on_kicks(path: Vec<f64>, frames: &Frames, beat: f64) -> Vec<f64> {
    let heard = |late: f64| -> f32 {
        path.iter()
            .map(|at| {
                let from = (at + late).max(0.0) as usize;
                let near = frames.kicks.iter().skip(from.saturating_sub(6)).take(14);
                near.fold(0.0f32, |most, &x| most.max(x))
            })
            .sum()
    };
    let late = if heard(beat / 2.0) > heard(0.0) {
        beat / 2.0
    } else {
        0.0
    };
    // The path is even enough for its neighbours to say how long each beat is.
    let moved = |i: usize| {
        let next = if i + 1 < path.len() {
            path[i + 1] - path[i]
        } else {
            path[i] - path[i - 1]
        };
        path[i] + next * late / beat
    };
    (0..path.len()).map(moved).filter(|&at| at >= 0.0).collect()
}

/// The first beat that starts a bar: where the sound of the bars around changes most.
fn bar_line(beats: &[f64], colour: &[[f32; COLOURS]]) -> usize {
    let beats: Vec<[f32; COLOURS]> = beats
        .windows(2)
        .map(|ends| {
            let from = (ends[0] as usize).min(colour.len() - 1);
            let part = &colour[from..(ends[1] as usize).clamp(from + 1, colour.len())];
            std::array::from_fn(|band| {
                part.iter().map(|row| row[band]).sum::<f32>() / part.len() as f32
            })
        })
        .collect();
    let sum = |bar: &[[f32; COLOURS]], band: usize| bar.iter().map(|beat| beat[band]).sum::<f32>();
    let mut change = [0.0f32; BAR];
    for (i, bars) in beats.windows(2 * BAR).enumerate() {
        let (before, after) = bars.split_at(BAR);
        change[(i + BAR) % BAR] += (0..COLOURS)
            .map(|band| (sum(after, band) - sum(before, band)).powi(2))
            .sum::<f32>()
            .sqrt();
    }
    (0..BAR)
        .max_by(|&a, &b| change[a].total_cmp(&change[b]))
        .unwrap_or(0)
}
