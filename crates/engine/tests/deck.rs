mod common;
use common::*;
use kmm_engine::{Deck, RenderMode::*};

fn assert_near(actual: f64, expected: f64, tolerance: f64) {
    assert!(
        (actual - expected).abs() <= tolerance,
        "{actual} is not within {tolerance} of {expected}"
    );
}

fn tone_at(rate: f64, key_lock: bool, semitones: f64) -> f64 {
    let mut deck = deck_with(&sine(440.0, 10.0), Realtime);
    deck.set_tempo(rate);
    deck.set_key_lock(key_lock);
    deck.set_semitones(semitones);
    deck.play();
    dominant_hz(&play_for(&mut deck, 6.0))
}

#[test]
fn key_lock_keeps_pitch() {
    assert_near(tone_at(0.92, true, 0.0), 440.0, 2.0);
    assert_near(tone_at(1.08, true, 0.0), 440.0, 2.0);
}

#[test]
fn without_key_lock_pitch_follows_tempo() {
    assert_near(tone_at(1.08, false, 0.0), 475.2, 2.0);
}

#[test]
fn semitones_shift_pitch() {
    assert_near(tone_at(1.0, true, 2.0), 493.9, 2.0);
}

#[test]
fn tempo_moves_position() {
    let mut deck = deck_with(&sine(440.0, 80.0), Realtime);
    deck.set_tempo(1.08);
    deck.play();
    play_for(&mut deck, 60.0);
    assert_near(deck.position(), 64.8, 0.05);
    assert_eq!(deck.underruns(), 0);
}

#[test]
fn clicks_follow_tempo() {
    let mut deck = deck_with(&clicks(120.0, 40.0), Realtime);
    deck.set_tempo(1.05);
    deck.play();
    let times = click_times(&play_for(&mut deck, 30.0));
    assert!(times.len() > 55, "found {} clicks", times.len());
    let mean = (times[times.len() - 2] - times[1]) / (times.len() - 3) as f64;
    assert_near(mean, 60.0 / 126.0, 0.0005);
}

#[test]
fn position_matches_what_is_heard() {
    let mut deck = deck_with(&clicks(120.0, 20.0), Realtime);
    deck.set_tempo(1.08);
    deck.seek(5.0);
    deck.play();
    let mut heard = Vec::new();
    let mut positions = Vec::new();
    for _ in 0..1500 {
        heard.extend(play_for(&mut deck, BLOCK as f64 / SR as f64));
        positions.push(deck.position());
    }
    for t in click_times(&heard).into_iter().skip(1).take(5) {
        let block = (t * SR as f64) as usize / BLOCK;
        let phase = (positions[block] - 0.1).rem_euclid(0.5);
        assert!(
            phase.min(0.5 - phase) < 0.006,
            "click heard at phase {phase}"
        );
    }
}

#[test]
fn seek_is_clamped() {
    let mut deck = deck_with(&sine(440.0, 3.0), Realtime);
    deck.seek(-5.0);
    assert_eq!(deck.position(), 0.0);
    deck.seek(1e9);
    assert_eq!(deck.position(), deck.duration());
    deck.seek(f64::NAN);
    assert_eq!(deck.position(), 0.0);
    deck.play();
    play_for(&mut deck, 1.0);
}

#[test]
fn stops_at_end() {
    let mut deck = deck_with(&sine(440.0, 1.0), Realtime);
    deck.play();
    let out = play_for(&mut deck, 2.0);
    assert!(!deck.is_playing());
    assert_eq!(deck.position(), deck.duration());
    assert_eq!(rms(&out[out.len() / 2 + 4800..]), 0.0);
}

#[test]
fn render_without_track_is_silent() {
    let mut deck = Deck::new(SR, Realtime);
    deck.play();
    assert_eq!(rms(&play_for(&mut deck, 0.27)), 0.0);
    assert!(!deck.is_playing());
    assert_eq!(deck.underruns(), 0);
}

#[test]
fn realtime_matches_offline() {
    let render = |mode| {
        let mut deck = deck_with(&clicks(124.0, 12.0), mode);
        play_for(&mut deck, 0.5); // both modes finish preparing while paused
        deck.play();
        let mut out = play_for(&mut deck, 2.0);
        deck.set_tempo(1.06);
        out.extend(play_for(&mut deck, 6.0));
        out
    };
    let (a, b) = (render(Realtime), render(Offline));
    let difference: Vec<f32> = a.iter().zip(&b).map(|(x, y)| x - y).collect();
    assert!(rms(&a) > 0.01);
    assert!(rms(&difference) < rms(&a) * 0.001);
}

#[test]
fn no_clicks_on_pause_or_seek() {
    let source = sine(440.0, 10.0);
    let mut deck = deck_with(&source, Realtime);
    deck.play();
    let mut out = play_for(&mut deck, 1.003);
    deck.pause();
    out.extend(play_for(&mut deck, 0.5));
    deck.play();
    out.extend(play_for(&mut deck, 0.507));
    deck.seek(7.1234);
    out.extend(play_for(&mut deck, 1.0));
    assert!(max_step(&out) <= 2.0 * max_step(&source));
}

#[test]
fn playing_again_after_pause_is_immediate() {
    let mut deck = deck_with(&sine(440.0, 10.0), Realtime);
    play_for(&mut deck, 0.5);
    deck.play();
    let out = play_for(&mut deck, 0.05);
    assert!(rms(&out[1000..]) > 0.2);
}

#[test]
fn new_track_replaces_old() {
    let mut deck = deck_with(&sine(440.0, 10.0), Realtime);
    deck.play();
    play_for(&mut deck, 1.0);
    load(&mut deck, &sine(880.0, 5.0));
    assert!(!deck.is_playing());
    assert_eq!(deck.position(), 0.0);
    assert_near(deck.duration(), 5.0, 1e-9);
    deck.play();
    assert_near(dominant_hz(&play_for(&mut deck, 3.0)), 880.0, 2.0);
}

/// Lets a paused deck settle, so nothing about the change is still pending.
fn change_while_paused(deck: &mut Deck) {
    play_for(deck, 0.5);
    deck.set_tempo(1.08);
    deck.set_key_lock(false);
    play_for(deck, 0.1);
}

fn assert_plays_faster_and_higher(deck: &mut Deck) {
    let start = deck.position();
    deck.play();
    assert_near(dominant_hz(&play_for(deck, 4.0)), 475.2, 2.0);
    assert_near(deck.position() - start, 4.0 * 1.08, 0.15);
}

#[test]
fn changes_made_while_paused_survive_a_seek() {
    let mut deck = deck_with(&sine(440.0, 20.0), Realtime);
    change_while_paused(&mut deck);
    deck.seek(5.0);
    assert_plays_faster_and_higher(&mut deck);
}

#[test]
fn changes_made_while_paused_survive_a_new_track() {
    let mut deck = deck_with(&sine(880.0, 20.0), Realtime);
    change_while_paused(&mut deck);
    load(&mut deck, &sine(440.0, 20.0));
    assert_plays_faster_and_higher(&mut deck);
}

#[test]
fn play_at_the_end_starts_over() {
    let mut deck = deck_with(&sine(440.0, 1.0), Realtime);
    deck.play();
    play_for(&mut deck, 2.0);
    assert!(!deck.is_playing());
    deck.play();
    let out = play_for(&mut deck, 0.5);
    assert!(deck.is_playing());
    assert!(deck.position() < 0.6);
    assert!(rms(&out[out.len() / 2..]) > 0.2);
}

#[test]
fn an_octave_up_does_not_underrun() {
    for tempo in [0.96, 0.92] {
        let mut deck = deck_with(&sine(440.0, 20.0), Realtime);
        deck.set_tempo(tempo);
        deck.set_semitones(12.0);
        deck.play();
        play_for(&mut deck, 10.0);
        assert_eq!(deck.underruns(), 0, "at {tempo}");
    }
}

#[test]
fn playing_right_after_loading_does_not_underrun() {
    for tempo in [0.92, 1.0, 1.08, 1.5] {
        for wait in 0..12 {
            let mut deck = deck_with(&sine(440.0, 20.0), Realtime);
            play_for(&mut deck, wait as f64 * BLOCK as f64 / SR as f64);
            deck.set_tempo(tempo);
            play_for(&mut deck, (wait % 3) as f64 * BLOCK as f64 / SR as f64);
            deck.play();
            play_for(&mut deck, 1.0);
            assert_eq!(deck.underruns(), 0, "at {tempo} after {wait} blocks");
        }
    }
}

#[test]
fn changing_speed_while_playing_does_not_underrun() {
    let mut deck = deck_with(&sine(440.0, 30.0), Realtime);
    deck.play();
    for step in 0..200 {
        deck.set_tempo(1.0 + 0.08 * (step as f64 / 7.0).sin());
        play_for(&mut deck, 0.05);
    }
    assert_eq!(deck.underruns(), 0);
}

#[test]
fn the_steady_pace_keeps_up_at_every_speed() {
    for tempo in [0.5, 0.92, 1.0, 1.08, 1.3, 1.5] {
        let mut deck = deck_with(&sine(440.0, 30.0), Realtime);
        deck.set_tempo(tempo);
        deck.play();
        play_for(&mut deck, 10.0);
        assert_eq!(deck.underruns(), 0, "at {tempo}");
    }
}
