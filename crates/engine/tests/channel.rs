//! Equaliser, filter, effects, limiter and meters.
mod common;
use common::*;
use kmm_engine::{Band::*, Command::*, DeckId::*, Engine, Fx, Grid, RenderMode::*};

fn run(engine: &mut Engine, secs: f64) -> Vec<f32> {
    let mut out = vec![0.0; (secs * SR as f64) as usize / BLOCK * BLOCK * 2];
    for block in out.chunks_mut(BLOCK * 2) {
        engine.render(block);
    }
    out
}

fn playing(samples: &[f32]) -> Engine {
    let mut engine = Engine::new(SR, Realtime);
    load(engine.deck_mut(A), samples);
    engine.apply(SetCrossfader(-1.0)).unwrap();
    engine.apply(SetGain(A, 1.0)).unwrap();
    engine.apply(Play(A)).unwrap();
    engine
}

/// Level of a tone after `commands`, in dB against the same tone untouched.
fn change(hz: f64, commands: &[kmm_engine::Command]) -> f64 {
    let tone = sine(hz, 3.0);
    let level = |commands: &[kmm_engine::Command]| {
        let mut engine = playing(&tone);
        for command in commands {
            engine.apply(*command).unwrap();
        }
        run(&mut engine, 0.7);
        rms(&run(&mut engine, 1.0))
    };
    20.0 * (level(commands).max(1e-9) / level(&[])).log10()
}

#[test]
fn a_flat_equaliser_changes_no_frequency() {
    for hz in [40.0, 120.0, 250.0, 500.0, 1000.0, 2500.0, 6000.0, 12000.0] {
        let mut engine = playing(&sine(hz, 3.0));
        run(&mut engine, 0.7);
        let level = rms(&run(&mut engine, 1.0)) / (0.5 / 2f64.sqrt());
        assert!((20.0 * level.log10()).abs() < 0.5, "{hz}: {level}");
    }
}

#[test]
fn each_band_can_be_removed() {
    for (band, inside, outside) in [
        (Low, 60.0, 1000.0),
        (Mid, 800.0, 60.0),
        (High, 9000.0, 800.0),
    ] {
        let cut = [SetEq(A, band, 0.0)];
        assert!(change(inside, &cut) < -30.0, "{band:?}");
        assert!(change(outside, &cut).abs() < 1.0, "{band:?}");
    }
    assert!((change(60.0, &[SetEq(A, Low, 2.0)]) - 6.0).abs() < 0.7);
}

#[test]
fn the_filter_cuts_highs_to_the_left_and_lows_to_the_right() {
    assert!(change(5000.0, &[SetFilter(A, -0.7)]) < -20.0);
    assert!(change(60.0, &[SetFilter(A, -0.7)]).abs() < 2.0);
    assert!(change(60.0, &[SetFilter(A, 0.7)]) < -20.0);
    assert!(change(9000.0, &[SetFilter(A, 0.7)]).abs() < 2.0);
    assert!(change(5000.0, &[SetFilter(A, 0.0)]).abs() < 0.1);
}

#[test]
fn nonsense_is_ignored() {
    let mut engine = playing(&sine(440.0, 3.0));
    for x in [f32::NAN, f32::INFINITY] {
        engine.apply(SetEq(A, Low, x)).unwrap();
        engine.apply(SetFilter(A, x)).unwrap();
        engine.apply(SetFxAmount(A, x)).unwrap();
        engine.apply(SetFx(A, Fx::Echo, x)).unwrap();
    }
    let out = run(&mut engine, 1.0);
    assert!(out.iter().all(|x| x.is_finite()));
    assert!(rms(&out) > 0.2);
}

#[test]
fn the_echo_repeats_in_time_and_rings_on_after_pause() {
    let grid = Grid {
        bpm: 120.0,
        first_beat: 0.0,
    };
    // One click only, at 1 s.
    let mut engine = playing(&clicks_from(1.0, 1.0, 1.5));
    engine.apply(SetGrid(A, Some(grid))).unwrap();
    engine.apply(SetFx(A, Fx::Echo, 0.5)).unwrap();
    engine.apply(SetFxAmount(A, 1.0)).unwrap();
    let mut out = run(&mut engine, 1.2);
    engine.apply(Pause(A)).unwrap();
    out.extend(run(&mut engine, 1.0));
    let times = click_times(&out);
    assert!(times.len() >= 3, "{times:?}");
    for pair in times[..3].windows(2) {
        assert!((pair[1] - pair[0] - 0.25).abs() < 0.003, "{times:?}");
    }
    let tail = run(&mut engine, 12.0);
    assert!(rms(&tail[tail.len() - 9600..]) < 1e-4);
}

#[test]
fn the_reverb_leaves_a_tail_that_dies() {
    let mut engine = playing(&sine(440.0, 5.0));
    engine.apply(SetFx(A, Fx::Reverb, 1.0)).unwrap();
    engine.apply(SetFxAmount(A, 1.0)).unwrap();
    run(&mut engine, 1.0);
    engine.apply(Pause(A)).unwrap();
    run(&mut engine, 0.05);
    assert!(rms(&run(&mut engine, 0.2)) > 0.01);
    run(&mut engine, 8.0);
    assert!(rms(&run(&mut engine, 0.2)) < 1e-4);
}

#[test]
fn the_beat_filter_moves_with_the_beat() {
    let mut engine = playing(&sine(6000.0, 10.0));
    engine
        .apply(SetGrid(
            A,
            Some(Grid {
                bpm: 120.0,
                first_beat: 0.0,
            }),
        ))
        .unwrap();
    engine.apply(SetFx(A, Fx::Sweep, 1.0)).unwrap();
    engine.apply(SetFxAmount(A, 1.0)).unwrap();
    run(&mut engine, 1.0);
    let levels: Vec<f64> = run(&mut engine, 2.0).chunks(4800).map(rms).collect();
    let (low, high) = levels
        .iter()
        .fold((f64::MAX, 0.0f64), |(l, h), x| (l.min(*x), h.max(*x)));
    assert!(high > low * 5.0, "{low} {high}");
}

#[test]
fn an_unused_effect_changes_nothing() {
    let untouched = run(&mut playing(&sine(440.0, 3.0)), 1.0);
    for fx in [Fx::Echo, Fx::Reverb, Fx::Sweep] {
        let mut engine = playing(&sine(440.0, 3.0));
        engine.apply(SetFx(A, fx, 1.0)).unwrap();
        assert_eq!(run(&mut engine, 1.0), untouched);
    }
}

#[test]
fn the_limiter_holds_loud_mixes_without_flattening_them() {
    let mut engine = playing(&sine(440.0, 4.0));
    engine.apply(SetGain(A, 4.0)).unwrap();
    run(&mut engine, 1.0);
    let out = run(&mut engine, 1.0);
    let peak = out.iter().fold(0.0f32, |p, x| p.max(x.abs()));
    assert!((0.9..=0.98).contains(&peak), "{peak}");
    // A clipped sine would be far louder than a clean one of the same peak.
    assert!((rms(&out) / peak as f64 - 0.5f64.sqrt()).abs() < 0.01);
}

#[test]
fn meters_follow_the_fader() {
    let mut engine = playing(&sine(440.0, 4.0));
    engine.apply(SetGain(A, 0.5)).unwrap();
    run(&mut engine, 0.5);
    engine.take_meters();
    run(&mut engine, 0.5);
    let meters = engine.take_meters();
    assert!((meters.decks[0] - 0.25).abs() < 0.02, "{meters:?}");
    assert_eq!(meters.decks[1], 0.0);
    assert!((meters.master - 0.25).abs() < 0.02);
    assert_eq!(engine.take_meters().master, 0.0);
}
