//! What the headphones play.
mod common;
use common::*;
use kmm_engine::{Command, Command::*, DeckId::*, Engine, RenderMode::*};

fn run(engine: &mut Engine, secs: f64) -> (Vec<f32>, Vec<f32>) {
    let len = (secs * SR as f64) as usize / BLOCK * BLOCK * 2;
    let (mut out, mut cue) = (vec![0.0; len], vec![0.0; len]);
    for (out, cue) in out.chunks_mut(BLOCK * 2).zip(cue.chunks_mut(BLOCK * 2)) {
        engine.render_with_cue(out, cue);
    }
    (out, cue)
}

/// Both decks playing the same tone. Returns the levels of the mix and the headphones.
fn levels(commands: &[Command]) -> (f64, f64) {
    let mut engine = Engine::new(SR, Realtime);
    for id in [A, B] {
        load(engine.deck_mut(id), &sine(440.0, 3.0));
        engine.apply(SetGain(id, 1.0)).unwrap();
    }
    engine.apply(SetCrossfader(-1.0)).unwrap();
    engine.apply(SetCueVolume(1.0)).unwrap();
    engine.apply(Play(B)).unwrap();
    for command in commands {
        engine.apply(*command).unwrap();
    }
    run(&mut engine, 0.7);
    let (out, cue) = run(&mut engine, 1.0);
    (rms(&out), rms(&cue))
}

const TONE: f64 = 0.5 * std::f64::consts::FRAC_1_SQRT_2;
fn close(level: f64, expected: f64) -> bool {
    (level - expected).abs() < 0.02
}

#[test]
fn a_cued_deck_is_heard_only_in_the_headphones() {
    let (out, cue) = levels(&[SetCue(B, true), SetVolume(B, 0.0)]);
    assert!(out < 1e-4, "{out}");
    assert!(close(cue, TONE), "{cue}");
}

#[test]
fn nothing_is_cued_at_first_or_after_letting_go() {
    assert!(levels(&[]).1 < 1e-4);
    assert!(levels(&[SetCue(B, true), SetCue(B, false)]).1 < 1e-4);
}

#[test]
fn the_mix_can_be_heard_in_the_headphones_too() {
    let (out, cue) = levels(&[Play(A), SetCueMix(1.0), SetCue(B, true)]);
    assert!(close(out, TONE) && close(cue, TONE), "{out} {cue}");
}

#[test]
fn the_headphones_have_their_own_volume_and_limiter() {
    assert!(close(
        levels(&[SetCue(B, true), SetCueVolume(0.5)]).1,
        TONE / 2.0
    ));
    let mut engine = Engine::new(SR, Realtime);
    load(engine.deck_mut(A), &sine(440.0, 3.0));
    for command in [
        SetGain(A, 4.0),
        SetVolume(A, 0.1),
        SetCue(A, true),
        SetCueVolume(1.0),
        Play(A),
    ] {
        engine.apply(command).unwrap();
    }
    let (_, cue) = run(&mut engine, 1.0);
    assert!(cue.iter().all(|s| s.abs() <= 1.0));
}

#[test]
fn listening_does_not_change_the_mix() {
    let tone = sine(440.0, 3.0);
    let mix = |commands: &[Command]| {
        let mut engine = Engine::new(SR, Realtime);
        load(engine.deck_mut(A), &tone);
        engine.apply(Play(A)).unwrap();
        for command in commands {
            engine.apply(*command).unwrap();
        }
        run(&mut engine, 0.5).0
    };
    assert_eq!(mix(&[]), mix(&[SetCue(A, true), SetCueMix(0.5)]));
}

#[test]
fn the_volume_is_a_fader() {
    assert!(close(levels(&[Play(A), SetVolume(A, 0.5)]).0, TONE / 2.0));
    let (out, _) = levels(&[Play(A), SetVolume(A, f32::NAN), SetCueMix(f32::NAN)]);
    assert!(close(out, TONE), "{out}");
}
