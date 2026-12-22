//! Plain C functions around the engine, for an AudioWorklet to call. The caller
//! owns the handle from `engine_new` and uses it from one thread only. Deck 0 is
//! A and any other number is B.
//!
//! Every pointer argument must be the one returned by `engine_new`.
#![allow(clippy::missing_safety_doc)]

use kmm_engine::{Command, CommandError, Deck, DeckId, Engine, Grid, RenderMode};

/// Samples (not frames) the shared buffer holds.
const BUFFER_LEN: usize = 96_000;
const STATE_LEN: usize = 6;

pub struct Handle {
    engine: Engine,
    /// Audio in either direction: rendered blocks out, track chunks in.
    buffer: Vec<f32>,
    state: [f64; STATE_LEN],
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

/// Renders interleaved stereo into the shared buffer.
#[no_mangle]
pub unsafe extern "C" fn engine_render(handle: *mut Handle, frames: usize) {
    let Handle { engine, buffer, .. } = &mut *handle;
    let len = (frames * 2).min(buffer.len());
    engine.render(&mut buffer[..len]);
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
        _ => return 2,
    };
    match (*handle).engine.apply(command) {
        Ok(()) => 0,
        Err(CommandError::NoGrid) => 1,
        Err(CommandError::OutOfRange) => 2,
    }
}

/// Points to: loaded, playing, position, duration, tempo, underruns.
#[no_mangle]
pub unsafe extern "C" fn engine_state(handle: *mut Handle, deck: u32) -> *const f64 {
    let handle = &mut *handle;
    let deck = handle.engine.deck(deck_id(deck));
    handle.state = [
        deck.is_loaded() as u32 as f64,
        deck.is_playing() as u32 as f64,
        deck.position(),
        deck.duration(),
        deck.tempo(),
        deck.underruns() as f64,
    ];
    handle.state.as_ptr()
}
