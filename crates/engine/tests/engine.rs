mod common;
use common::*;
use kmm_engine::{Command::*, CommandError, DeckId::*, Engine, Grid, RenderMode::*};

const A_GRID: Grid = Grid {
    bpm: 124.0,
    first_beat: 0.10,
};
const B_GRID: Grid = Grid {
    bpm: 128.0,
    first_beat: 0.37,
};

fn play(engine: &mut Engine, secs: f64) -> Vec<f32> {
    let mut out = vec![0.0; (secs * SR as f64) as usize / BLOCK * BLOCK * 2];
    for block in out.chunks_mut(BLOCK * 2) {
        engine.render(block);
    }
    out
}

/// Keeps one channel only, so each deck can be measured inside the mix.
fn only(channel: usize, mut samples: Vec<f32>) -> Vec<f32> {
    samples
        .iter_mut()
        .skip(1 - channel)
        .step_by(2)
        .for_each(|s| *s = 0.0);
    samples
}

fn channel(channel: usize, mix: &[f32]) -> Vec<f32> {
    mix.chunks_exact(2).flat_map(|f| [f[channel]; 2]).collect()
}

/// Deck A on the left at 124 BPM, deck B on the right at 128 BPM, both playing.
fn two_grids(secs: f64) -> Engine {
    let mut engine = Engine::new(SR, Realtime);
    load(
        engine.deck_mut(A),
        &only(0, clicks_from(A_GRID.bpm, A_GRID.first_beat, secs)),
    );
    load(
        engine.deck_mut(B),
        &only(1, clicks_from(B_GRID.bpm, B_GRID.first_beat, secs)),
    );
    engine.apply(SetGrid(A, Some(A_GRID))).unwrap();
    engine.apply(SetGrid(B, Some(B_GRID))).unwrap();
    engine.apply(Play(A)).unwrap();
    play(&mut engine, 0.7);
    engine.apply(Play(B)).unwrap();
    play(&mut engine, 1.3);
    engine
}

/// Largest distance between a click of B and the nearest click of A, in seconds.
fn worst_misalignment(mix: &[f32]) -> f64 {
    let (a, b) = (click_times(&channel(0, mix)), click_times(&channel(1, mix)));
    assert!(
        a.len() >= 4 && b.len() >= 4,
        "{} and {} clicks",
        a.len(),
        b.len()
    );
    b[1..b.len() - 1]
        .iter()
        .map(|t| a.iter().map(|u| (t - u).abs()).fold(f64::MAX, f64::min))
        .fold(0.0, f64::max)
}

#[test]
fn sync_matches_tempo() {
    let mut engine = two_grids(20.0);
    engine.apply(Sync(B)).unwrap();
    assert!((engine.deck(B).tempo() - 0.96875).abs() < 1e-6);
    assert_eq!(engine.deck(A).tempo(), 1.0);
}

#[test]
fn sync_aligns_phase() {
    let mut engine = two_grids(20.0);
    assert!(worst_misalignment(&play(&mut engine, 3.0)) > 0.02);
    engine.apply(Sync(B)).unwrap();
    play(&mut engine, 2.0);
    let worst = worst_misalignment(&play(&mut engine, 4.0));
    assert!(worst < 0.005, "{worst}");
}

#[test]
fn sync_follows_a_deck_that_is_not_at_original_tempo() {
    let mut engine = two_grids(20.0);
    engine.apply(SetTempo(A, 1.05)).unwrap();
    play(&mut engine, 1.0);
    engine.apply(Sync(B)).unwrap();
    play(&mut engine, 1.0);
    let worst = worst_misalignment(&play(&mut engine, 4.0));
    assert!(worst < 0.005, "{worst}");
}

#[test]
fn syncing_both_decks_in_a_row_still_aligns() {
    let mut engine = two_grids(20.0);
    engine.apply(Sync(A)).unwrap();
    play(&mut engine, 0.05);
    engine.apply(Sync(B)).unwrap();
    play(&mut engine, 1.0);
    let worst = worst_misalignment(&play(&mut engine, 4.0));
    assert!(worst < 0.005, "{worst}");
}

#[test]
fn sync_holds_for_five_minutes() {
    let mut engine = two_grids(320.0);
    engine.apply(Sync(B)).unwrap();
    let mut block = [0.0; BLOCK * 2];
    for _ in 0..(296 * SR as usize / BLOCK) {
        engine.render(&mut block);
    }
    let worst = worst_misalignment(&play(&mut engine, 4.0));
    assert!(worst < 0.005, "{worst}");
    assert_eq!(engine.deck(A).underruns() + engine.deck(B).underruns(), 0);
}

#[test]
fn sync_to_a_stopped_deck_only_matches_tempo() {
    let mut engine = two_grids(20.0);
    engine.apply(Pause(A)).unwrap();
    let before = engine.deck(B).position();
    engine.apply(Sync(B)).unwrap();
    assert_eq!(engine.deck(B).position(), before);
    assert!((engine.deck(B).tempo() - 0.96875).abs() < 1e-6);
}

#[test]
fn sync_without_grid_changes_nothing() {
    let mut engine = two_grids(20.0);
    engine.apply(SetGrid(A, None)).unwrap();
    let before = engine.deck(B).position();
    assert_eq!(engine.apply(Sync(B)), Err(CommandError::NoGrid));
    assert_eq!(engine.deck(B).tempo(), 1.0);
    assert_eq!(engine.deck(B).position(), before);
}

#[test]
fn sync_out_of_range_changes_nothing() {
    let mut engine = two_grids(20.0);
    engine
        .apply(SetGrid(
            A,
            Some(Grid {
                bpm: 60.0,
                first_beat: 0.0,
            }),
        ))
        .unwrap();
    engine
        .apply(SetGrid(
            B,
            Some(Grid {
                bpm: 170.0,
                first_beat: 0.0,
            }),
        ))
        .unwrap();
    let before = engine.deck(B).position();
    assert_eq!(engine.apply(Sync(B)), Err(CommandError::OutOfRange));
    assert_eq!(engine.deck(B).tempo(), 1.0);
    assert_eq!(engine.deck(B).position(), before);
}

#[test]
fn impossible_grid_is_refused() {
    let mut engine = two_grids(20.0);
    for bpm in [0.0, -1.0, f64::NAN, f64::INFINITY] {
        let grid = Some(Grid {
            bpm,
            first_beat: 0.0,
        });
        assert_eq!(
            engine.apply(SetGrid(A, grid)),
            Err(CommandError::OutOfRange)
        );
    }
    assert_eq!(engine.apply(Sync(B)), Ok(()));
}

#[test]
fn a_new_track_forgets_the_old_grid() {
    let mut engine = two_grids(20.0);
    load(engine.deck_mut(A), &sine(440.0, 5.0));
    assert_eq!(engine.apply(Sync(B)), Err(CommandError::NoGrid));
}

/// Levels of A (left) and B (right) with the crossfader at `x`.
fn levels(x: f32) -> (f64, f64) {
    let mut engine = Engine::new(SR, Realtime);
    load(engine.deck_mut(A), &only(0, sine(440.0, 5.0)));
    load(engine.deck_mut(B), &only(1, sine(440.0, 5.0)));
    engine.apply(SetCrossfader(x)).unwrap();
    engine.apply(Play(A)).unwrap();
    engine.apply(Play(B)).unwrap();
    play(&mut engine, 0.5);
    let mix = play(&mut engine, 2.0);
    (rms(&channel(0, &mix)), rms(&channel(1, &mix)))
}

#[test]
fn crossfader_ends_silence_other_deck() {
    let (a, b) = levels(-1.0);
    assert!(a > 0.1 && b < 1e-6, "{a} {b}");
    let (a, b) = levels(1.0);
    assert!(b > 0.1 && a < 1e-6, "{a} {b}");
}

#[test]
fn crossfader_center_is_minus_3_db() {
    let (center, _) = levels(0.0);
    let (full, _) = levels(-1.0);
    assert!((center / full - 0.707).abs() < 0.01);
}

#[test]
fn output_never_exceeds_one() {
    let loud: Vec<f32> = sine(100.0, 5.0).iter().map(|s| s * 2.0).collect();
    let mut engine = Engine::new(SR, Realtime);
    for id in [A, B] {
        load(engine.deck_mut(id), &loud);
        engine.apply(SetGain(id, 1.0)).unwrap();
        engine.apply(Play(id)).unwrap();
    }
    let mix = play(&mut engine, 3.0);
    let peak = mix.iter().fold(0.0f32, |m, s| m.max(s.abs()));
    // The limiter's ceiling is a little below full scale.
    assert!(peak <= 1.0 && peak > 0.95, "{peak}");
}

#[test]
fn nonsense_mixer_values_are_ignored() {
    let mut engine = two_grids(10.0);
    engine.apply(SetCrossfader(f32::NAN)).unwrap();
    engine.apply(SetGain(A, f32::NAN)).unwrap();
    assert!(play(&mut engine, 1.0).iter().all(|s| s.is_finite()));
}

#[test]
fn sync_aligns_at_extreme_pitch() {
    let mut engine = two_grids(20.0);
    engine.apply(SetSemitones(B, 12.0)).unwrap();
    engine.apply(SetTempo(A, 0.8)).unwrap();
    play(&mut engine, 1.0);
    engine.apply(Sync(B)).unwrap();
    play(&mut engine, 1.0);
    let worst = worst_misalignment(&play(&mut engine, 4.0));
    // An octave up, the stretcher itself moves beats by a few milliseconds.
    assert!(worst < 0.010, "{worst}");
}

#[test]
fn sync_right_after_the_leader_seeks_still_aligns() {
    let mut engine = two_grids(20.0);
    engine.apply(Seek(A, 6.2)).unwrap();
    play(&mut engine, 0.02);
    engine.apply(Sync(B)).unwrap();
    play(&mut engine, 1.0);
    let worst = worst_misalignment(&play(&mut engine, 4.0));
    assert!(worst < 0.005, "{worst}");
}

#[test]
fn a_quiet_track_can_be_raised() {
    let level = |gain: f32| {
        let mut engine = Engine::new(SR, Realtime);
        let quiet: Vec<f32> = sine(440.0, 4.0).iter().map(|x| x * 0.05).collect();
        load(engine.deck_mut(A), &quiet);
        for command in [SetGain(A, gain), SetCrossfader(-1.0), Play(A)] {
            engine.apply(command).unwrap();
        }
        rms(&play(&mut engine, 2.0)[SR as usize..])
    };
    let raised = level(2.0) / level(1.0);
    assert!((raised - 2.0).abs() < 0.05, "{raised}");
}
