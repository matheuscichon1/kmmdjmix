mod common;
use common::*;
use kmm_engine::{DeckId, Engine, MixKind, Part, RenderMode, SetPhase};

fn engine_with(a: &[f32], b: &[f32]) -> Engine {
    let mut engine = Engine::new(SR, RenderMode::Realtime);
    load(engine.deck_mut(DeckId::A), a);
    load(engine.deck_mut(DeckId::B), b);
    engine
}

fn part(deck: DeckId, id: u32) -> Part {
    Part {
        deck,
        id,
        entry: 0.0,
        tempo: 1.0,
        glide_from: 0.0,
        glide_to: 0.0,
        final_tempo: 1.0,
        gain: 1.0,
        exit: 1e9,
        mix_seconds: 0.0,
        bar_seconds: 0.0,
        mix: MixKind::Fade,
    }
}

fn run(engine: &mut Engine, secs: f64) -> Vec<f32> {
    let mut out = vec![0.0; (secs * SR as f64) as usize / BLOCK * BLOCK * 2];
    for block in out.chunks_mut(BLOCK * 2) {
        engine.render(block);
    }
    out
}

/// Starts and drops the silence before the first sound was ready.
fn start(engine: &mut Engine, at: f64) {
    engine.start_set(at);
    for _ in 0..1000 {
        if engine.set_state().phase == SetPhase::Playing {
            return;
        }
        run(engine, 0.003);
    }
    panic!("never started");
}

#[test]
fn mixes_on_the_beat() {
    // 120 into 125 BPM, the second slowed to match: every click falls together.
    let mut engine = engine_with(
        &clicks_from(120.0, 0.25, 30.0),
        &clicks_from(125.0, 0.1, 30.0),
    );
    engine.conduct(Part {
        exit: 8.25,
        mix_seconds: 8.0,
        ..part(DeckId::A, 0)
    });
    engine.conduct(Part {
        entry: 0.1,
        tempo: 0.96,
        final_tempo: 0.96,
        ..part(DeckId::B, 1)
    });
    start(&mut engine, 0.0);
    let times = click_times(&run(&mut engine, 22.0));
    assert!(times.len() > 40, "{}", times.len());
    for pair in times.windows(2) {
        assert!((pair[1] - pair[0] - 0.5).abs() < 0.005, "{pair:?}");
    }
    let state = engine.set_state();
    assert_eq!((state.part, state.is_mixing), (1, false));
    assert!(!engine.deck(DeckId::A).is_playing());
}

#[test]
fn every_kind_keeps_the_level_and_ends_clean() {
    for mix in [MixKind::Cut, MixKind::Fade, MixKind::Bass, MixKind::Filter] {
        let mut engine = engine_with(&sine(300.0, 20.0), &sine(301.0, 20.0));
        let mix_seconds = if mix == MixKind::Cut { 0.0 } else { 4.0 };
        engine.conduct(Part {
            exit: 4.0,
            mix_seconds,
            mix,
            ..part(DeckId::A, 0)
        });
        engine.conduct(part(DeckId::B, 1));
        start(&mut engine, 0.0);
        let out = run(&mut engine, 12.0);
        let second = |n: usize| rms(&out[n * SR as usize * 2..(n + 1) * SR as usize * 2]);
        let alone = second(1);
        assert!((second(10) / alone - 1.0).abs() < 0.02, "{mix:?}");
        for n in 3..9 {
            assert!(
                second(n) > alone * 0.5,
                "{mix:?} second {n}: {}",
                second(n) / alone
            );
        }
        assert!(max_step(&out) < 0.12, "{mix:?} clicks: {}", max_step(&out));
    }
}

#[test]
fn a_bass_swap_never_has_two_basses() {
    let mut engine = engine_with(&sine(60.0, 20.0), &sine(60.0, 20.0));
    engine.conduct(Part {
        exit: 2.0,
        mix_seconds: 8.0,
        mix: MixKind::Bass,
        ..part(DeckId::A, 0)
    });
    engine.conduct(Part {
        entry: 0.0,
        ..part(DeckId::B, 1)
    });
    start(&mut engine, 0.0);
    let out = run(&mut engine, 12.0);
    let alone = rms(&out[SR as usize..SR as usize * 3]);
    for second in out.chunks(SR as usize) {
        assert!(rms(second) < alone * 1.15, "{}", rms(second) / alone);
    }
}

#[test]
fn glides_to_the_final_tempo() {
    let mut engine = engine_with(&clicks_from(120.0, 0.0, 60.0), &sine(100.0, 1.0));
    engine.conduct(Part {
        tempo: 0.9,
        glide_from: 4.0,
        glide_to: 12.0,
        ..part(DeckId::A, 0)
    });
    start(&mut engine, 0.0);
    // 4 s at 0.9, then 8 s of track while going from 0.9 to 1.
    let expected = 4.0 / 0.9 + 8.0 / 0.1 * (1.0f64 / 0.9).ln();
    run(&mut engine, expected);
    let position = engine.set_state().position;
    assert!((position - 12.0).abs() < 0.03, "{position}");
    run(&mut engine, 0.1);
    assert_eq!(engine.deck(DeckId::A).tempo(), 1.0);
}

#[test]
fn starts_in_the_middle_of_a_mix_on_the_beat() {
    let mut engine = engine_with(
        &clicks_from(120.0, 0.25, 30.0),
        &clicks_from(125.0, 0.1, 30.0),
    );
    engine.conduct(Part {
        exit: 8.25,
        mix_seconds: 8.0,
        ..part(DeckId::A, 0)
    });
    engine.conduct(Part {
        entry: 0.1,
        tempo: 0.96,
        final_tempo: 0.96,
        ..part(DeckId::B, 1)
    });
    start(&mut engine, 12.0);
    assert!(engine.set_state().is_mixing);
    for pair in click_times(&run(&mut engine, 8.0)).windows(2) {
        assert!((pair[1] - pair[0] - 0.5).abs() < 0.005, "{pair:?}");
    }
}

#[test]
fn a_late_track_waits_for_the_next_bar() {
    let mut engine = engine_with(
        &clicks_from(120.0, 0.0, 40.0),
        &clicks_from(120.0, 0.0, 40.0),
    );
    engine.conduct(Part {
        exit: 2.0,
        mix_seconds: 4.0,
        bar_seconds: 2.0,
        ..part(DeckId::A, 0)
    });
    start(&mut engine, 0.0);
    run(&mut engine, 5.0);
    assert_eq!(engine.set_state().part, 0);
    engine.conduct(part(DeckId::B, 1));
    let times = click_times(&run(&mut engine, 8.0));
    for pair in times.windows(2) {
        assert!((pair[1] - pair[0] - 0.5).abs() < 0.005, "{pair:?}");
    }
    assert_eq!(engine.set_state().part, 1);
}

#[test]
fn goes_on_when_the_track_ends_too_soon() {
    let mut engine = engine_with(&sine(300.0, 3.0), &sine(300.0, 20.0));
    engine.conduct(Part {
        exit: 2.0,
        mix_seconds: 8.0,
        ..part(DeckId::A, 0)
    });
    engine.conduct(part(DeckId::B, 1));
    start(&mut engine, 0.0);
    run(&mut engine, 4.0);
    let state = engine.set_state();
    assert_eq!((state.part, state.is_mixing), (1, false));
}

#[test]
fn stops_at_the_end_and_when_told() {
    let mut engine = engine_with(&sine(300.0, 20.0), &sine(300.0, 20.0));
    engine.conduct(Part {
        exit: 2.0,
        mix: MixKind::End,
        ..part(DeckId::A, 0)
    });
    start(&mut engine, 0.0);
    let out = run(&mut engine, 4.0);
    assert_eq!(engine.set_state().phase, SetPhase::Finished);
    assert!(rms(&out[SR as usize * 5..]) < 1e-4);

    engine.stop_set();
    assert_eq!(engine.set_state().phase, SetPhase::Off);
    engine.conduct(part(DeckId::B, 3));
    start(&mut engine, 1.0);
    engine.stop_set();
    run(&mut engine, 0.1);
    assert!(!engine.deck(DeckId::B).is_playing());
}

#[test]
fn preview_and_export_are_the_same_sound() {
    // The export has every track at once; the preview gets the second one while playing.
    let (a, b) = (
        clicks_from(120.0, 0.25, 30.0),
        clicks_from(125.0, 0.1, 30.0),
    );
    let first = Part {
        tempo: 0.95,
        glide_from: 1.0,
        glide_to: 5.0,
        exit: 8.25,
        mix_seconds: 4.0,
        mix: MixKind::Bass,
        ..part(DeckId::A, 0)
    };
    let second = Part {
        entry: 0.1,
        tempo: 0.96,
        glide_from: 5.0,
        glide_to: 9.0,
        ..part(DeckId::B, 1)
    };
    let play = |late: bool| {
        let mut engine = Engine::new(SR, RenderMode::Realtime);
        load(engine.deck_mut(DeckId::A), &a);
        engine.conduct(first);
        if !late {
            load(engine.deck_mut(DeckId::B), &b);
            engine.conduct(second);
        }
        start(&mut engine, 0.0);
        let mut out = run(&mut engine, 3.0);
        if late {
            load(engine.deck_mut(DeckId::B), &b);
            engine.conduct(second);
        }
        out.extend(run(&mut engine, 15.0));
        out
    };
    let (export, preview) = (play(false), play(true));
    let difference: Vec<f32> = export.iter().zip(&preview).map(|(x, y)| x - y).collect();
    assert!(
        rms(&difference) < rms(&export) * 0.001,
        "{}",
        rms(&difference) / rms(&export)
    );
}
