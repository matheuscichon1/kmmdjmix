use kmm_analysis::follow;
use std::f64::consts::TAU;

const SR: u32 = 48_000;

fn noise(seed: &mut u32) -> f64 {
    *seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
    *seed as f64 / u32::MAX as f64 * 2.0 - 1.0
}

/// Soft kicks on the beat, loud hats between, and a chord that changes with the bar.
fn song(beat_at: impl Fn(f64) -> f64, seconds: f64) -> Vec<f32> {
    let mut seed = 1;
    (0..(seconds * SR as f64) as usize)
        .flat_map(|i| {
            let t = i as f64 / SR as f64;
            let beat = beat_at(t);
            if beat < 0.0 {
                return [0.0; 2];
            }
            let since = beat.fract() * 0.47;
            let hat = (beat + 0.5).fract() * 0.47;
            let hz = [220.0, 174.6, 261.6, 196.0][(beat / 4.0) as usize % 4];
            let x = 0.4 * (-since * 25.0).exp() * (TAU * 55.0 * since).sin()
                + 0.3 * (-hat * 80.0).exp() * noise(&mut seed)
                + 0.05 * ((TAU * hz * t).sin() + (TAU * hz * 1.5 * t).sin());
            [x as f32; 2]
        })
        .collect()
}

/// 126.5 BPM at the start, 128.5 after 90 seconds. The first beat is at 0.35 s.
fn drifting(t: f64) -> f64 {
    let t = t - 0.35;
    (126.5 * t + t * t / 90.0) / 60.0
}

#[test]
fn follows_a_tempo_that_drifts() {
    let beats = follow(&song(drifting, 90.0), SR, 127.5).expect("a beat");
    assert!(beats.len() > 180, "{}", beats.len());
    let first = drifting(beats[0]).round();
    assert_eq!(first.rem_euclid(4.0), 0.0, "starts on a bar line");
    for (i, &at) in beats.iter().enumerate() {
        let off = (drifting(at) - first - i as f64) * 60.0 / 127.5;
        assert!(off.abs() < 0.012, "beat {i} is off by {off}");
    }
}

#[test]
fn a_silent_break_does_not_lose_the_beat() {
    let mut samples = song(drifting, 90.0);
    samples[40 * 2 * SR as usize..46 * 2 * SR as usize].fill(0.0);
    let beats = follow(&samples, SR, 127.5).expect("a beat");
    let first = drifting(beats[0]).round();
    for (i, &at) in beats.iter().enumerate() {
        let off = (drifting(at) - first - i as f64) * 60.0 / 127.5;
        assert!(off.abs() < 0.025, "beat {i} is off by {off}");
    }
}

#[test]
fn says_when_there_is_no_beat_to_follow() {
    let mut seed = 7;
    let hiss: Vec<f32> = (0..60 * 2 * SR)
        .map(|_| noise(&mut seed) as f32 * 0.2)
        .collect();
    let pad: Vec<f32> = (0..60 * 2 * SR)
        .map(|i| (TAU * 220.0 * (i / 2) as f64 / SR as f64).sin() as f32 * 0.2)
        .collect();
    // Far from the tempo it was told.
    let other = song(|t| t * 100.0 / 60.0, 60.0);
    for (name, samples) in [("hiss", &hiss), ("pad", &pad), ("other", &other)] {
        assert!(follow(samples, SR, 127.5).is_none(), "{name}");
    }
    assert!(follow(&[], SR, 127.5).is_none());
    assert!(follow(&[0.0; 960_000], SR, 127.5).is_none());
    assert!(follow(&hiss, SR, 0.0).is_none());
    assert!(follow(&[f32::NAN; 960_000], SR, 127.5).is_none());
}

#[test]
fn the_grid_of_a_wandering_track_starts_on_a_kick() {
    let read = kmm_analysis::analyse(&song(drifting, 90.0), SR);
    assert!(!read.steady);
    let beat = drifting(read.first_beat);
    assert!((beat - beat.round()).abs() < 0.06, "{beat}");
}
