//! Loops, jumps and sync while playing: always audible, always on the beat.
mod common;
use common::*;
use kmm_engine::{Command::*, DeckId::*, Engine, Grid, RenderMode::*};

const GRID: Grid = Grid {
    bpm: 120.0,
    first_beat: 0.1,
};

fn playing(samples: &[f32], grid: Option<Grid>) -> Engine {
    let mut engine = Engine::new(SR, Realtime);
    load(engine.deck_mut(A), samples);
    engine.apply(SetGrid(A, grid)).unwrap();
    engine.apply(SetCrossfader(-1.0)).unwrap();
    engine.apply(Play(A)).unwrap();
    run(&mut engine, 1.0);
    engine
}

fn run(engine: &mut Engine, secs: f64) -> Vec<f32> {
    let mut out = vec![0.0; (secs * SR as f64) as usize / BLOCK * BLOCK * 2];
    for block in out.chunks_mut(BLOCK * 2) {
        engine.render(block);
    }
    out
}

fn quietest(out: &[f32]) -> f64 {
    out.chunks(960).map(rms).fold(f64::MAX, f64::min)
}

/// Largest error in the distance between neighbouring clicks.
fn unevenness(out: &[f32], beat: f64) -> f64 {
    let times = click_times(out);
    assert!(times.len() > 3, "{} clicks", times.len());
    times
        .windows(2)
        .map(|w| (w[1] - w[0] - beat).abs())
        .fold(0.0, f64::max)
}

#[test]
fn a_loop_repeats_without_gaps_or_drift() {
    let mut engine = playing(&clicks(120.0, 30.0), Some(GRID));
    engine.apply(SetLoop(A, 0.6, 2.6)).unwrap();
    let out = run(&mut engine, 12.0);
    assert!(unevenness(&out, 0.5) < 0.004);
    let at = engine.deck(A).position();
    assert!((0.6..2.6).contains(&at), "{at}");
    assert_eq!(engine.deck(A).loop_region(), Some((0.6, 2.6)));
    assert_eq!(engine.deck(A).underruns(), 0);
}

#[test]
fn a_loop_shorter_than_the_audio_already_prepared_works() {
    let mut engine = playing(&sine(220.0, 30.0), Some(GRID));
    engine.apply(SetLoop(A, 0.85, 0.975)).unwrap();
    run(&mut engine, 1.0);
    for _ in 0..200 {
        run(&mut engine, 0.01);
        let at = engine.deck(A).position();
        assert!((0.84..0.98).contains(&at), "{at}");
    }
}

#[test]
fn leaving_a_loop_plays_on() {
    let mut engine = playing(&clicks(120.0, 30.0), Some(GRID));
    engine.apply(SetLoop(A, 0.6, 1.6)).unwrap();
    run(&mut engine, 4.0);
    engine.apply(ClearLoop(A)).unwrap();
    assert!(unevenness(&run(&mut engine, 4.0), 0.5) < 0.004);
    assert!(engine.deck(A).position() > 2.6);
    assert_eq!(engine.deck(A).loop_region(), None);
}

#[test]
fn a_loop_at_the_end_keeps_the_track_playing() {
    let mut engine = playing(&sine(220.0, 4.0), Some(GRID));
    engine.apply(SetLoop(A, 3.0, 9.0)).unwrap();
    let out = run(&mut engine, 10.0);
    assert!(engine.deck(A).is_playing());
    assert!(quietest(&out) > 0.1);
}

#[test]
fn an_impossible_loop_is_refused() {
    let mut engine = playing(&sine(220.0, 4.0), None);
    for (from, to) in [
        (2.0, 2.0),
        (3.0, 1.0),
        (f64::NAN, 2.0),
        (1.0, f64::NAN),
        (8.0, 9.0),
        (1.0, 1.001),
    ] {
        assert!(engine.apply(SetLoop(A, from, to)).is_err(), "{from} {to}");
    }
    assert_eq!(engine.deck(A).loop_region(), None);
}

#[test]
fn a_new_track_and_an_outside_seek_drop_the_loop() {
    let mut engine = playing(&sine(220.0, 10.0), None);
    engine.apply(SetLoop(A, 1.0, 2.0)).unwrap();
    engine.apply(Seek(A, 1.5)).unwrap();
    assert!(engine.deck(A).loop_region().is_some());
    engine.apply(Seek(A, 5.0)).unwrap();
    assert_eq!(engine.deck(A).loop_region(), None);
    engine.apply(SetLoop(A, 5.0, 6.0)).unwrap();
    load(engine.deck_mut(A), &sine(220.0, 10.0));
    assert_eq!(engine.deck(A).loop_region(), None);
}

#[test]
fn a_jump_is_never_silent_and_stays_on_the_beat() {
    let mut engine = playing(&clicks(120.0, 30.0), Some(GRID));
    run(&mut engine, 0.23);
    let before = engine.deck(A).position();
    engine.apply(Jump(A, 10.1)).unwrap();
    let out = run(&mut engine, 4.0);
    assert!(unevenness(&out, 0.5) < 0.004);
    let moved = engine.deck(A).position() - before - 4.0;
    let beats = moved / 0.5;
    assert!((beats - beats.round()).abs() < 0.02, "{beats}");
    assert!((moved - (10.1 - before)).abs() <= 0.26, "{moved}");

    let mut engine = playing(&sine(220.0, 30.0), None);
    engine.apply(Jump(A, 10.0)).unwrap();
    assert!(quietest(&run(&mut engine, 1.0)) > 0.1);
    let at = engine.deck(A).position();
    assert!((at - 11.0).abs() < 0.02, "{at}");
}

#[test]
fn a_jump_while_paused_is_exact() {
    let mut engine = playing(&clicks(120.0, 30.0), Some(GRID));
    engine.apply(Pause(A)).unwrap();
    engine.apply(Jump(A, 7.3)).unwrap();
    assert!((engine.deck(A).position() - 7.3).abs() < 1e-3);
}

#[test]
fn sync_is_never_silent() {
    let mut engine = Engine::new(SR, Realtime);
    for (id, bpm) in [(A, 124.0), (B, 128.0)] {
        load(engine.deck_mut(id), &sine(220.0, 30.0));
        engine
            .apply(SetGrid(
                id,
                Some(Grid {
                    bpm,
                    first_beat: 0.2,
                }),
            ))
            .unwrap();
        engine.apply(Play(id)).unwrap();
        run(&mut engine, 0.33);
    }
    engine.apply(SetCrossfader(1.0)).unwrap();
    run(&mut engine, 0.5);
    engine.apply(Sync(B)).unwrap();
    assert!(quietest(&run(&mut engine, 1.0)) > 0.1);
}
