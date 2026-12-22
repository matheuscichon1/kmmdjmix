use crate::deck::{Deck, Grid, RenderMode, MAX_TEMPO, MIN_TEMPO};
use std::f32::consts::FRAC_PI_4;

/// Time between a sync and the synced deck being heard again. Must exceed the
/// time a deck needs to refill after a seek (about 110 ms).
const SYNC_LEAD_SECONDS: f64 = 0.15;
const RAMP_SECONDS: f32 = 0.005;
const DEFAULT_GAIN: f32 = 0.7;
const BLOCK: usize = 128;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DeckId {
    A,
    B,
}

impl DeckId {
    fn other(self) -> DeckId {
        match self {
            DeckId::A => DeckId::B,
            DeckId::B => DeckId::A,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Command {
    Play(DeckId),
    Pause(DeckId),
    /// Seconds.
    Seek(DeckId, f64),
    /// 1.0 is the original tempo.
    SetTempo(DeckId, f64),
    SetKeyLock(DeckId, bool),
    SetSemitones(DeckId, f64),
    SetGrid(DeckId, Option<Grid>),
    /// Matches this deck to the other one, once.
    Sync(DeckId),
    /// 0 to 1.
    SetGain(DeckId, f32),
    /// -1 is deck A only, 1 is deck B only.
    SetCrossfader(f32),
}

/// The command was refused and changed nothing.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CommandError {
    NoGrid,
    OutOfRange,
}

/// Two decks and the mix between them.
pub struct Engine {
    sample_rate: f64,
    decks: [Deck; 2],
    gains: [f32; 2],
    crossfader: f32,
    /// Level applied to each deck, gliding towards gain × crossfader.
    levels: [f32; 2],
    level_step: f32,
}

impl Engine {
    pub fn new(sample_rate: u32, mode: RenderMode) -> Engine {
        let mut engine = Engine {
            sample_rate: sample_rate as f64,
            decks: [Deck::new(sample_rate, mode), Deck::new(sample_rate, mode)],
            gains: [DEFAULT_GAIN; 2],
            crossfader: 0.0,
            levels: [0.0; 2],
            level_step: 1.0 / (sample_rate as f32 * RAMP_SECONDS),
        };
        engine.levels = engine.target_levels();
        engine
    }

    pub fn deck(&self, id: DeckId) -> &Deck {
        &self.decks[id as usize]
    }

    pub fn deck_mut(&mut self, id: DeckId) -> &mut Deck {
        &mut self.decks[id as usize]
    }

    pub fn apply(&mut self, command: Command) -> Result<(), CommandError> {
        match command {
            Command::Play(id) => self.deck_mut(id).play(),
            Command::Pause(id) => self.deck_mut(id).pause(),
            Command::Seek(id, seconds) => self.deck_mut(id).seek(seconds),
            Command::SetTempo(id, rate) => self.deck_mut(id).set_tempo(rate),
            Command::SetKeyLock(id, on) => self.deck_mut(id).set_key_lock(on),
            Command::SetSemitones(id, value) => self.deck_mut(id).set_semitones(value),
            Command::SetGrid(id, grid) => {
                let valid = |g: Grid| g.bpm.is_finite() && g.bpm > 0.0 && g.first_beat.is_finite();
                if !grid.is_none_or(valid) {
                    return Err(CommandError::OutOfRange);
                }
                self.deck_mut(id).set_grid(grid);
            }
            Command::Sync(id) => return self.sync(id),
            Command::SetGain(id, gain) if gain.is_finite() => {
                self.gains[id as usize] = gain.clamp(0.0, 1.0);
            }
            Command::SetCrossfader(x) if x.is_finite() => self.crossfader = x.clamp(-1.0, 1.0),
            Command::SetGain(..) | Command::SetCrossfader(_) => {}
        }
        Ok(())
    }

    fn sync(&mut self, id: DeckId) -> Result<(), CommandError> {
        let (follower, leader) = (self.deck(id), self.deck(id.other()));
        let (Some(own), Some(target)) = (follower.grid(), leader.grid()) else {
            return Err(CommandError::NoGrid);
        };
        let tempo = target.bpm * leader.tempo() / own.bpm;
        if !(MIN_TEMPO..=MAX_TEMPO).contains(&tempo) {
            return Err(CommandError::OutOfRange);
        }

        let lead = (SYNC_LEAD_SECONDS * self.sample_rate) as usize;
        let phase = (leader.position_after(lead) - target.first_beat) * target.bpm / 60.0;
        let both_playing = follower.is_playing() && leader.is_playing();
        let deck = self.deck_mut(id);
        deck.set_tempo(tempo);
        if both_playing {
            // The point nearest to where the deck would be, on the leader's phase.
            let beat = (deck.position_after(lead) - own.first_beat) * own.bpm / 60.0;
            let aligned = phase + (beat - phase).round();
            let period = 60.0 / own.bpm;
            let mut seconds = own.first_beat + aligned * period;
            if seconds < 0.0 {
                seconds += period;
            }
            deck.seek_after(seconds, lead);
        }
        Ok(())
    }

    /// Writes interleaved stereo within -1 to 1.
    pub fn render(&mut self, out: &mut [f32]) {
        let targets = self.target_levels();
        let mut deck_audio = [0.0; BLOCK * 2];
        for block in out.chunks_mut(BLOCK * 2) {
            block.fill(0.0);
            for (i, deck) in self.decks.iter_mut().enumerate() {
                let audio = &mut deck_audio[..block.len()];
                deck.render(audio);
                for (mix, frame) in block.chunks_mut(2).zip(audio.chunks(2)) {
                    let distance = targets[i] - self.levels[i];
                    self.levels[i] += distance.clamp(-self.level_step, self.level_step);
                    for (m, s) in mix.iter_mut().zip(frame) {
                        *m += s * self.levels[i];
                    }
                }
            }
            for sample in block {
                *sample = sample.clamp(-1.0, 1.0);
            }
        }
    }

    /// Equal-power crossfade: both decks sit 3 dB down in the middle.
    fn target_levels(&self) -> [f32; 2] {
        let angle = (self.crossfader + 1.0) * FRAC_PI_4;
        [self.gains[0] * angle.cos(), self.gains[1] * angle.sin()]
    }
}
