use kmm_analysis::{analyse, Analysis};
use std::f64::consts::TAU;

const SR: u32 = 48_000;

fn stereo(seconds: f64, mut at: impl FnMut(f64) -> f64) -> Vec<f32> {
    (0..(seconds * SR as f64) as usize)
        .flat_map(|i| [at(i as f64 / SR as f64) as f32; 2])
        .collect()
}

fn noise(seed: &mut u32) -> f64 {
    *seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
    *seed as f64 / u32::MAX as f64 * 2.0 - 1.0
}

/// Kick on every beat, hats between, and a bass note on the first of each bar.
fn groove(beat_at: impl Fn(f64) -> f64, seconds: f64, bpm: f64) -> Vec<f32> {
    let mut seed = 1;
    stereo(seconds, |t| {
        let beat = beat_at(t);
        if beat < 0.0 {
            return 0.0;
        }
        let since = beat.fract() * 60.0 / bpm;
        let hat = (beat + 0.5).fract() * 60.0 / bpm;
        let mut x = 0.6 * (-since * 25.0).exp() * (TAU * 55.0 * since).sin();
        x += 0.15 * (-hat * 80.0).exp() * noise(&mut seed);
        if (beat as u64).is_multiple_of(4) {
            x += 0.25 * (-since * 6.0).exp() * (TAU * 82.0 * since).sin();
        }
        x
    })
}

fn steady_groove(bpm: f64, first: f64) -> Analysis {
    analyse(&groove(|t| (t - first) * bpm / 60.0, 60.0, bpm), SR)
}

#[test]
fn tempo_and_beats() {
    for bpm in [
        70.0, 90.0, 100.0, 122.5, 124.0, 128.0, 140.0, 150.0, 174.0, 180.0,
    ] {
        let result = steady_groove(bpm, 0.35);
        let found = result.bpm.expect("a tempo");
        // Half and double are the same pulse; the page folds them into a range.
        let ratio = [0.5, 1.0, 2.0]
            .into_iter()
            .min_by(|a, b| (found - bpm * a).abs().total_cmp(&(found - bpm * b).abs()))
            .unwrap();
        assert!((found / ratio - bpm).abs() < 0.05, "{bpm}: {found}");
        let beat = 60.0 / bpm / ratio.max(1.0);
        let off = (result.first_beat - 0.35).rem_euclid(beat);
        assert!(off.min(beat - off) < 0.010, "{bpm}: beat off by {off}");
        assert!(result.steady, "{bpm}");
    }
}

#[test]
fn first_beat_starts_a_bar() {
    let result = steady_groove(124.0, 0.35);
    let bar = 4.0 * 60.0 / 124.0;
    let off = (result.first_beat - 0.35).rem_euclid(bar);
    assert!(off.min(bar - off) < 0.010, "{off}");
    assert!(result.first_beat >= 0.0 && result.first_beat < bar);
}

#[test]
fn a_tempo_that_wanders_is_reported() {
    // Speeds up from 100 to 130 BPM over a minute.
    let samples = groove(|t| (100.0 * t + 0.25 * t * t) / 60.0, 60.0, 115.0);
    assert!(!analyse(&samples, SR).steady);
}

fn chords(chords: &[[f64; 3]]) -> Vec<f32> {
    stereo(32.0, |t| {
        let chord = chords[(t / 2.0) as usize % chords.len()];
        let voice = |hz: f64| {
            (1..5)
                .map(|h| (TAU * hz * h as f64 * t).sin() / h as f64)
                .sum::<f64>()
        };
        0.08 * chord.iter().map(|&hz| voice(hz)).sum::<f64>()
    })
}

#[test]
fn keys() {
    const C: [f64; 3] = [261.63, 329.63, 392.0];
    const F: [f64; 3] = [174.61, 220.0, 261.63];
    const G: [f64; 3] = [196.0, 246.94, 293.66];
    const AM: [f64; 3] = [220.0, 261.63, 329.63];
    const DM: [f64; 3] = [146.83, 174.61, 220.0];
    const E: [f64; 3] = [164.81, 207.65, 246.94];
    assert_eq!(analyse(&chords(&[C, F, G, C]), SR).key, Some(0), "C major");
    assert_eq!(
        analyse(&chords(&[AM, DM, E, AM]), SR).key,
        Some(21),
        "A minor"
    );
}

#[test]
fn loudness() {
    // BS.1770: a full-scale 997 Hz sine in both channels reads 0 LUFS.
    let result = analyse(&stereo(10.0, |t| 0.1 * (TAU * 997.0 * t).sin()), SR);
    assert!((result.lufs.unwrap() + 20.0).abs() < 0.2, "{result:?}");
    assert!((result.true_peak + 20.0).abs() < 0.2, "{result:?}");
}

#[test]
fn odd_input_is_harmless() {
    for samples in [
        vec![],
        vec![0.0; 7],
        vec![0.0; 20 * SR as usize],
        vec![f32::NAN; 200_000],
    ] {
        let result = analyse(&samples, SR);
        assert_eq!((result.bpm, result.key, result.lufs), (None, None, None));
    }
}
