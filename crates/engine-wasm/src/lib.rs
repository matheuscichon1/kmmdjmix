//! Plain C functions around the engine, for an AudioWorklet to call. The caller
//! owns the handle from `engine_new` and uses it from one thread only. Deck 0 is
//! A and any other number is B.
//!
//! Every pointer argument must be the one returned by `engine_new`.
#![allow(clippy::missing_safety_doc)]

use kmm_engine::{
    Band, Command, CommandError, Deck, DeckId, Engine, Fx, Grid, MixKind, Part, RenderMode,
    SetPhase,
};

/// Samples (not frames) the shared buffer holds.
const BUFFER_LEN: usize = 96_000;
const STATE_LEN: usize = 8;

pub struct Handle {
    engine: Engine,
    /// Audio in either direction: rendered blocks out, track chunks in.
    buffer: Vec<f32>,
    state: [f64; STATE_LEN],
    meters: [f64; 3],
    set: [f64; 4],
}

impl Handle {
    fn deck(&mut self, deck: u32) -> &mut Deck {
        self.engine.deck_mut(deck_id(deck))
    }
}

fn deck_id(deck: u32) -> DeckId {
    if deck == 0 {
        DeckId::A
    } else {
        DeckId::B
    }
}

#[no_mangle]
pub extern "C" fn engine_new(sample_rate: u32) -> *mut Handle {
    Box::into_raw(Box::new(Handle {
        engine: Engine::new(sample_rate, RenderMode::Realtime),
        buffer: vec![0.0; BUFFER_LEN],
        state: [0.0; STATE_LEN],
        meters: [0.0; 3],
        set: [0.0; 4],
    }))
}

#[no_mangle]
pub unsafe extern "C" fn engine_buffer(handle: *mut Handle) -> *mut f32 {
    (*handle).buffer.as_mut_ptr()
}

#[no_mangle]
pub extern "C" fn engine_buffer_len() -> usize {
    BUFFER_LEN
}

/// Renders interleaved stereo into the shared buffer, followed by as much for
/// the headphones.
#[no_mangle]
pub unsafe extern "C" fn engine_render(handle: *mut Handle, frames: usize) {
    let Handle { engine, buffer, .. } = &mut *handle;
    let len = (frames * 2).min(buffer.len() / 2);
    let (out, cue) = buffer[..len * 2].split_at_mut(len);
    engine.render_with_cue(out, cue);
}

#[no_mangle]
pub unsafe extern "C" fn engine_begin_track(handle: *mut Handle, deck: u32, frames: usize) {
    (*handle).deck(deck).begin_track(frames);
}

/// Appends the first `len` samples of the shared buffer to the track.
#[no_mangle]
pub unsafe extern "C" fn engine_push_samples(handle: *mut Handle, deck: u32, len: usize) {
    let Handle { engine, buffer, .. } = &mut *handle;
    let len = len.min(buffer.len());
    engine.deck_mut(deck_id(deck)).push_samples(&buffer[..len]);
}

#[no_mangle]
pub unsafe extern "C" fn engine_finish_track(handle: *mut Handle, deck: u32) {
    (*handle).deck(deck).finish_track();
}

/// Returns 0 when applied, 1 for a missing grid and 2 for a value out of range.
/// `kind` follows the `COMMANDS` table in `web/src/audio/protocol.ts`.
#[no_mangle]
pub unsafe extern "C" fn engine_command(
    handle: *mut Handle,
    kind: u32,
    deck: u32,
    a: f64,
    b: f64,
) -> u32 {
    let id = deck_id(deck);
    let command = match kind {
        0 => Command::Play(id),
        1 => Command::Pause(id),
        2 => Command::Sync(id),
        3 => Command::Seek(id, a),
        4 => Command::SetTempo(id, a),
        5 => Command::SetKeyLock(id, a != 0.0),
        6 => Command::SetSemitones(id, a),
        7 => Command::SetGrid(
            id,
            Some(Grid {
                bpm: a,
                first_beat: b,
            }),
        ),
        8 => Command::SetGrid(id, None),
        9 => Command::SetGain(id, a as f32),
        10 => Command::SetCrossfader(a as f32),
        11 => Command::Jump(id, a),
        12 => Command::SetLoop(id, a, b),
        13 => Command::ClearLoop(id),
        14 => Command::SetEq(id, Band::Low, a as f32),
        15 => Command::SetEq(id, Band::Mid, a as f32),
        16 => Command::SetEq(id, Band::High, a as f32),
        17 => Command::SetFilter(id, a as f32),
        18 => Command::SetFx(id, Fx::Echo, a as f32),
        19 => Command::SetFx(id, Fx::Reverb, a as f32),
        20 => Command::SetFx(id, Fx::Sweep, a as f32),
        21 => Command::SetFxAmount(id, a as f32),
        22 => Command::SetVolume(id, a as f32),
        23 => Command::SetCue(id, a != 0.0),
        24 => Command::SetCueMix(a as f32),
        25 => Command::SetCueVolume(a as f32),
        _ => return 2,
    };
    match (*handle).engine.apply(command) {
        Ok(()) => 0,
        Err(CommandError::NoGrid) => 1,
        Err(CommandError::OutOfRange) => 2,
    }
}

/// Points to: loaded, playing, position, duration, tempo, underruns, and where
/// the loop starts and ends, which are equal when there is none.
#[no_mangle]
pub unsafe extern "C" fn engine_state(handle: *mut Handle, deck: u32) -> *const f64 {
    let handle = &mut *handle;
    let deck = handle.engine.deck(deck_id(deck));
    let (from, to) = deck.loop_region().unwrap_or_default();
    handle.state = [
        deck.is_loaded() as u32 as f64,
        deck.is_playing() as u32 as f64,
        deck.position(),
        deck.duration(),
        deck.tempo(),
        deck.underruns() as f64,
        from,
        to,
    ];
    handle.state.as_ptr()
}

/// Points to the loudest samples since the last call: deck A, deck B, the mix.
#[no_mangle]
pub unsafe extern "C" fn engine_meters(handle: *mut Handle) -> *const f64 {
    let handle = &mut *handle;
    let meters = handle.engine.take_meters();
    handle.meters = [meters.decks[0], meters.decks[1], meters.master].map(f64::from);
    handle.meters.as_ptr()
}

/// Hands over one track of the set. See `Part` in the engine.
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn engine_conduct(
    handle: *mut Handle,
    deck: u32,
    id: u32,
    mix: u32,
    gain: f64,
    entry: f64,
    exit: f64,
    mix_seconds: f64,
    bar_seconds: f64,
    tempo: f64,
    glide_from: f64,
    glide_to: f64,
    final_tempo: f64,
) {
    (*handle).engine.conduct(Part {
        deck: deck_id(deck),
        id,
        entry,
        tempo,
        glide_from,
        glide_to,
        final_tempo,
        gain: gain as f32,
        exit,
        mix_seconds,
        bar_seconds,
        mix: match mix {
            0 => MixKind::Cut,
            1 => MixKind::Fade,
            2 => MixKind::Bass,
            3 => MixKind::Filter,
            _ => MixKind::End,
        },
    });
}

#[no_mangle]
pub unsafe extern "C" fn engine_start_set(handle: *mut Handle, seconds: f64) {
    (*handle).engine.start_set(seconds);
}

#[no_mangle]
pub unsafe extern "C" fn engine_stop_set(handle: *mut Handle) {
    (*handle).engine.stop_set();
}

/// Points to: phase (off, starting, playing, finished), part, position, mixing.
#[no_mangle]
pub unsafe extern "C" fn engine_set_state(handle: *mut Handle) -> *const f64 {
    let handle = &mut *handle;
    let state = handle.engine.set_state();
    let phase = match state.phase {
        SetPhase::Off => 0.0,
        SetPhase::Starting => 1.0,
        SetPhase::Playing => 2.0,
        SetPhase::Finished => 3.0,
    };
    let mixing = state.is_mixing as u32 as f64;
    handle.set = [phase, state.part as f64, state.position, mixing];
    handle.set.as_ptr()
}
