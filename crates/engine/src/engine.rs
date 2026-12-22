use crate::channel::{Band, Channel};
use crate::deck::{Deck, Grid, RenderMode, MAX_TEMPO, MIN_TEMPO};
use crate::fx::{Fx, MAX_BEATS, MIN_BEATS};
use crate::limiter::Limiter;
use crate::set::Conductor;
use std::f32::consts::{FRAC_PI_2, FRAC_PI_4};

const RAMP_SECONDS: f32 = 0.005;
/// Room for bringing quiet tracks up to the level of the others (12 dB).
const MAX_GAIN: f32 = 4.0;
const DEFAULT_GAIN: f32 = 0.7;
const BLOCK: usize = 128;
/// Tempo for effects while a deck has no grid.
const USUAL_BPM: f64 = 120.0;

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
    /// Seconds. Keeps the beat and never goes silent while playing.
    Jump(DeckId, f64),
    /// From and to, in seconds.
    SetLoop(DeckId, f64, f64),
    ClearLoop(DeckId),
    /// 1.0 is the original tempo.
    SetTempo(DeckId, f64),
    SetKeyLock(DeckId, bool),
    SetSemitones(DeckId, f64),
    SetGrid(DeckId, Option<Grid>),
    /// Matches this deck to the other one, once.
    Sync(DeckId),
    /// Up to 4. The headphones hear it, unlike the volume.
    SetGain(DeckId, f32),
    /// The fader, 0 to 1. A set ignores it.
    SetVolume(DeckId, f32),
    /// Sends the deck to the headphones, whatever its volume.
    SetCue(DeckId, bool),
    /// What the headphones play: 0 is the cued decks, 1 is the mix.
    SetCueMix(f32),
    /// 0 to 1.
    SetCueVolume(f32),
    /// 0 removes the band, 1 leaves it alone, 2 is 6 dB more.
    SetEq(DeckId, Band, f32),
    /// -1 to 0 removes highs, 0 to 1 removes lows.
    SetFilter(DeckId, f32),
    /// The effect and its length in beats.
    SetFx(DeckId, Fx, f32),
    /// 0 to 1.
    SetFxAmount(DeckId, f32),
    /// -1 is deck A only, 1 is deck B only.
    SetCrossfader(f32),
}

/// The command was refused and changed nothing.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CommandError {
    NoGrid,
    OutOfRange,
}

/// Loudest samples since the last reading. Above 1 the limiter had to work.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Meters {
    pub decks: [f32; 2],
    pub master: f32,
}

/// Two decks and the mix between them.
pub struct Engine {
    decks: [Deck; 2],
    channels: [Channel; 2],
    limiter: Limiter,
    meters: Meters,
    gains: [f32; 2],
    volumes: [f32; 2],
    cued: [bool; 2],
    cue_mix: f32,
    cue_volume: f32,
    /// Levels in the headphones: deck A, deck B, the mix. They glide too.
    cue_levels: [f32; 3],
    cue_limiter: Limiter,
    crossfader: f32,
    /// Level applied to each deck, gliding towards gain × crossfader.
    levels: [f32; 2],
    level_step: f32,
    sample_rate: f64,
    pub(crate) conductor: Conductor,
}

impl Engine {
    pub fn new(sample_rate: u32, mode: RenderMode) -> Engine {
        let mut engine = Engine {
            decks: [Deck::new(sample_rate, mode), Deck::new(sample_rate, mode)],
            channels: [0, 1].map(|_| Channel::new(sample_rate as f32)),
            limiter: Limiter::new(sample_rate as f32),
            meters: Meters::default(),
            gains: [DEFAULT_GAIN; 2],
            volumes: [1.0; 2],
            cued: [false; 2],
            cue_mix: 0.0,
            cue_volume: DEFAULT_GAIN,
            cue_levels: [0.0; 3],
            cue_limiter: Limiter::new(sample_rate as f32),
            crossfader: 0.0,
            levels: [0.0; 2],
            level_step: 1.0 / (sample_rate as f32 * RAMP_SECONDS),
            sample_rate: sample_rate as f64,
            conductor: Conductor::default(),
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
            Command::Jump(id, seconds) => self.deck_mut(id).jump(seconds),
            Command::SetLoop(id, from, to) => {
                if !self.deck_mut(id).set_loop(from, to) {
                    return Err(CommandError::OutOfRange);
                }
            }
            Command::ClearLoop(id) => self.deck_mut(id).clear_loop(),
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
                self.set_gain(id, gain);
            }
            Command::SetVolume(id, volume) if volume.is_finite() => {
                self.volumes[id as usize] = volume.clamp(0.0, 1.0);
            }
            Command::SetCue(id, on) => self.cued[id as usize] = on,
            Command::SetCueMix(mix) if mix.is_finite() => self.cue_mix = mix.clamp(0.0, 1.0),
            Command::SetCueVolume(volume) if volume.is_finite() => {
                self.cue_volume = volume.clamp(0.0, 1.0);
            }
            Command::SetCrossfader(x) if x.is_finite() => self.crossfader = x.clamp(-1.0, 1.0),
            Command::SetEq(id, band, gain) if gain.is_finite() => {
                self.channels[id as usize].set_band(band, gain);
            }
            Command::SetFilter(id, cut) if cut.is_finite() => {
                self.channels[id as usize].set_filter(cut);
            }
            Command::SetFx(id, fx, beats) if beats.is_finite() => {
                let effects = &mut self.channels[id as usize].effects;
                effects.kind = fx;
                effects.beats = beats.clamp(MIN_BEATS, MAX_BEATS);
            }
            Command::SetFxAmount(id, amount) if amount.is_finite() => {
                self.channels[id as usize].effects.amount = amount.clamp(0.0, 1.0);
            }
            Command::SetGain(..)
            | Command::SetVolume(..)
            | Command::SetCueMix(_)
            | Command::SetCueVolume(_)
            | Command::SetCrossfader(_)
            | Command::SetEq(..)
            | Command::SetFilter(..)
            | Command::SetFx(..)
            | Command::SetFxAmount(..) => {}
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

        let both_playing = follower.is_playing() && leader.is_playing();
        let restart = follower.changes_steps(tempo);
        self.deck_mut(id).set_tempo(tempo);
        if both_playing {
            let lead = if restart {
                self.deck(id).refill_frames() as f64
            } else {
                self.deck(id).frames_until_splice(tempo)
            };
            let leader_at = self.deck(id.other()).position_after(lead);
            let phase = (leader_at - target.first_beat) * target.bpm / 60.0;
            let deck = self.deck_mut(id);
            // The point nearest to where the deck would be, on the leader's phase.
            let beat = (deck.position_after(lead) - own.first_beat) * own.bpm / 60.0;
            let aligned = phase + (beat - phase).round();
            let period = 60.0 / own.bpm;
            let mut seconds = own.first_beat + aligned * period;
            if seconds < 0.0 {
                seconds += period;
            }
            if restart {
                deck.seek(seconds);
            } else {
                deck.splice_to(seconds);
            }
        }
        Ok(())
    }

    /// Writes interleaved stereo within -1 to 1, 2 ms after it was mixed.
    pub fn render(&mut self, out: &mut [f32]) {
        self.render_with_cue(out, &mut []);
    }

    /// Also writes what the headphones play, in step with the mix. `cue` is as
    /// long as `out`, or empty when nobody listens.
    pub fn render_with_cue(&mut self, out: &mut [f32], cue: &mut [f32]) {
        let mut deck_audio = [0.0; BLOCK * 2];
        let mut rest = out;
        let mut cue_rest = cue;
        cue_rest.fill(0.0);
        while !rest.is_empty() {
            let frames = self.run_set((rest.len() / 2).min(BLOCK));
            let (block, after) = rest.split_at_mut(frames * 2);
            rest = after;
            let cue_len = block.len().min(cue_rest.len());
            let (cue_block, cue_after) = cue_rest.split_at_mut(cue_len);
            cue_rest = cue_after;
            let cue_targets = self.cue_targets();
            let targets = self.target_levels();
            block.fill(0.0);
            for (i, target) in targets.into_iter().enumerate() {
                let audio = &mut deck_audio[..block.len()];
                let deck = &mut self.decks[i];
                let bpm = deck.grid().map_or(USUAL_BPM, |grid| grid.bpm);
                let first_beat = deck.grid().map_or(0.0, |grid| grid.first_beat);
                let beat = (deck.position() - first_beat) * bpm / 60.0;
                let beat_seconds = (60.0 / bpm / deck.tempo()) as f32;
                deck.render(audio);
                let channel = &mut self.channels[i];
                channel.run(audio);
                mix_in(
                    cue_block,
                    audio,
                    &mut self.cue_levels[i],
                    cue_targets[i],
                    self.level_step,
                );
                for frame in audio.chunks_mut(2) {
                    let distance = target - self.levels[i];
                    self.levels[i] += distance.clamp(-self.level_step, self.level_step);
                    frame.iter_mut().for_each(|s| *s *= self.levels[i]);
                }
                channel.effects.run(audio, beat, beat_seconds);
                self.meters.decks[i] = self.meters.decks[i].max(peak(audio));
                for (mix, sample) in block.iter_mut().zip(audio) {
                    *mix += *sample;
                }
            }
            self.meters.master = self.meters.master.max(peak(block));
            mix_in(
                cue_block,
                block,
                &mut self.cue_levels[2],
                cue_targets[2],
                self.level_step,
            );
            self.limiter.run(block);
            self.cue_limiter.run(cue_block);
        }
    }

    /// Reads the meters and starts them over.
    pub fn take_meters(&mut self) -> Meters {
        std::mem::take(&mut self.meters)
    }

    pub(crate) fn sample_rate(&self) -> f64 {
        self.sample_rate
    }

    pub(crate) fn set_gain(&mut self, id: DeckId, gain: f32) {
        self.gains[id as usize] = gain.clamp(0.0, MAX_GAIN);
    }

    pub(crate) fn set_band(&mut self, id: DeckId, band: Band, gain: f32) {
        self.channels[id as usize].set_band(band, gain);
    }

    pub(crate) fn set_filter(&mut self, id: DeckId, cut: f32) {
        self.channels[id as usize].set_filter(cut);
    }

    /// Equal-power crossfade: both decks sit 3 dB down in the middle. A set does
    /// its own fading instead.
    fn target_levels(&self) -> [f32; 2] {
        if self.conductor.is_on() {
            let levels = self.conductor.levels;
            return [self.gains[0] * levels[0], self.gains[1] * levels[1]];
        }
        let angle = (self.crossfader + 1.0) * FRAC_PI_4;
        [
            self.gains[0] * self.volumes[0] * angle.cos(),
            self.gains[1] * self.volumes[1] * angle.sin(),
        ]
    }

    /// Before the fader and the effects, so a track can be prepared unheard.
    fn cue_targets(&self) -> [f32; 3] {
        let angle = self.cue_mix * FRAC_PI_2;
        let deck = |i: usize| {
            if self.cued[i] {
                self.gains[i] * self.cue_volume * angle.cos()
            } else {
                0.0
            }
        };
        [deck(0), deck(1), self.cue_volume * angle.sin()]
    }
}

/// Adds `from` at a level that glides to `target`.
fn mix_in(to: &mut [f32], from: &[f32], level: &mut f32, target: f32, step: f32) {
    for (to, from) in to.chunks_mut(2).zip(from.chunks(2)) {
        *level += (target - *level).clamp(-step, step);
        to[0] += from[0] * *level;
        to[1] += from[1] * *level;
    }
}

fn peak(samples: &[f32]) -> f32 {
    samples.iter().fold(0.0, |peak, s| s.abs().max(peak))
}
