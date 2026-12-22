//! Plays one track into the next by itself. Everything is tied to the position of
//! the track that is ending, so it stays on the beat however the work is timed.
use crate::channel::Band;
use crate::engine::{DeckId, Engine};
use std::f64::consts::FRAC_PI_2;

/// A track that arrives late needs this long to get ready.
const NOTICE_SECONDS: f64 = 0.5;
/// Smaller corrections of the tempo cannot be heard.
const TEMPO_STEP: f64 = 1e-4;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum MixKind {
    Cut,
    Fade,
    /// The basses change places halfway.
    Bass,
    /// The old track thins out.
    Filter,
    /// Nothing comes after.
    End,
}

/// One track's place in a set. Positions and lengths are in seconds of this track.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Part {
    pub deck: DeckId,
    pub id: u32,
    pub entry: f64,
    /// Until `glide_from`. Then it moves evenly to `final_tempo` at `glide_to`.
    pub tempo: f64,
    pub glide_from: f64,
    pub glide_to: f64,
    pub final_tempo: f64,
    pub gain: f32,
    /// Where the next track starts, `mix_seconds` before this one is gone.
    pub exit: f64,
    pub mix_seconds: f64,
    /// 0 when the track has no grid.
    pub bar_seconds: f64,
    pub mix: MixKind,
}

impl Part {
    fn tempo_at(&self, position: f64) -> f64 {
        if position >= self.glide_to {
            return self.final_tempo;
        }
        let way = (position - self.glide_from) / (self.glide_to - self.glide_from);
        self.tempo + (self.final_tempo - self.tempo) * way.clamp(0.0, 1.0)
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum SetPhase {
    /// The decks are the person's.
    #[default]
    Off,
    /// Parts may be waiting, and nothing sounds yet.
    Starting,
    Playing,
    Finished,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SetState {
    pub phase: SetPhase,
    /// The track that leads, until the mix out of it is over.
    pub part: u32,
    pub position: f64,
    pub is_mixing: bool,
}

#[derive(Default)]
pub(crate) struct Conductor {
    phase: SetPhase,
    lead: Option<Part>,
    next: Option<Part>,
    mixing: bool,
    /// By deck, from 0 to 1.
    pub levels: [f32; 2],
}

impl Conductor {
    pub fn is_on(&self) -> bool {
        self.phase != SetPhase::Off
    }
}

impl Engine {
    /// Takes the first part, or the one after it. Its track must be on its deck.
    pub fn conduct(&mut self, mut part: Part) {
        self.settle(part.deck);
        self.set_gain(part.deck, part.gain);
        self.conductor.levels[part.deck as usize] = 0.0;
        let deck = self.deck_mut(part.deck);
        deck.pause();
        deck.set_tempo(part.tempo_at(part.entry));
        deck.seek(part.entry);
        let Some(mut lead) = self.conductor.lead else {
            part.exit = part.exit.max(part.entry);
            self.conductor.lead = Some(part);
            return;
        };
        self.conductor.next = Some(part);
        let deck = self.deck(lead.deck);
        if self.conductor.phase == SetPhase::Playing && deck.is_playing() {
            let soonest = deck.position() + NOTICE_SECONDS * deck.tempo();
            if soonest > lead.exit {
                lead.exit = if lead.bar_seconds > 0.0 {
                    let bars = ((soonest - lead.exit) / lead.bar_seconds).ceil();
                    lead.exit + bars * lead.bar_seconds
                } else {
                    soonest
                };
                self.conductor.lead = Some(lead);
            }
        }
    }

    /// Starts at a position of the first part's track, as soon as the decks are ready.
    pub fn start_set(&mut self, position: f64) {
        let Some(lead) = self.conductor.lead else {
            return;
        };
        self.conductor.phase = SetPhase::Starting;
        self.conductor.levels[lead.deck as usize] = 1.0;
        let deck = self.deck_mut(lead.deck);
        deck.set_tempo(lead.tempo_at(position));
        deck.seek(position);
        if let Some(next) = self.conductor.next {
            if position > lead.exit {
                self.conductor.mixing = true;
                let since = (position - lead.exit) / lead.final_tempo;
                self.deck_mut(next.deck)
                    .seek(next.entry + since * next.tempo);
                self.mix(lead, next);
            }
        }
    }

    pub fn stop_set(&mut self) {
        for deck in [DeckId::A, DeckId::B] {
            self.deck_mut(deck).pause();
            self.settle(deck);
        }
        self.conductor = Conductor::default();
    }

    pub fn set_state(&self) -> SetState {
        let Conductor {
            phase,
            lead,
            mixing,
            ..
        } = self.conductor;
        SetState {
            phase,
            part: lead.map_or(0, |part| part.id),
            position: lead.map_or(0.0, |part| self.deck(part.deck).position()),
            is_mixing: mixing,
        }
    }

    /// Does what is due now. Returns how many of `frames` may be rendered before
    /// something else is.
    pub(crate) fn run_set(&mut self, frames: usize) -> usize {
        let Some(lead) = self.conductor.lead else {
            return frames;
        };
        let next = self.conductor.next;
        match self.conductor.phase {
            SetPhase::Off | SetPhase::Finished => return frames,
            SetPhase::Starting => {
                let mixing = self.conductor.mixing;
                let joining = next.filter(|_| mixing);
                let ready = self.deck(lead.deck).is_ready()
                    && joining.is_none_or(|next| self.deck(next.deck).is_ready());
                if !ready {
                    return frames;
                }
                self.deck_mut(lead.deck).play();
                if let Some(next) = joining {
                    self.deck_mut(next.deck).play();
                }
                self.conductor.phase = SetPhase::Playing;
            }
            SetPhase::Playing => {}
        }

        self.follow_tempo(lead);
        let deck = self.deck(lead.deck);
        let (position, ended) = (deck.position(), !deck.is_playing());
        let until = (lead.exit - position) / deck.tempo() * self.sample_rate();
        if !self.conductor.mixing {
            if !ended && until >= 0.5 {
                return frames.min(until.ceil() as usize);
            }
            if lead.mix == MixKind::End {
                self.deck_mut(lead.deck).pause();
                self.conductor.phase = SetPhase::Finished;
                return frames;
            }
            let Some(next) = next else {
                return frames; // not here yet, so the old track plays on
            };
            self.deck_mut(next.deck).play();
            self.conductor.mixing = true;
        }
        if let Some(next) = next {
            self.follow_tempo(next);
            if ended || position >= lead.exit + lead.mix_seconds {
                self.hand_over(lead, next);
            } else {
                self.mix(lead, next);
            }
        }
        frames
    }

    fn follow_tempo(&mut self, part: Part) {
        let deck = self.deck_mut(part.deck);
        let tempo = part.tempo_at(deck.position());
        let is_last_step = tempo == part.final_tempo && deck.tempo() != tempo;
        if is_last_step || (deck.tempo() - tempo).abs() > TEMPO_STEP {
            deck.set_tempo(tempo);
        }
    }

    fn mix(&mut self, lead: Part, next: Part) {
        let gone = self.deck(lead.deck).position() - lead.exit;
        let way = (gone / lead.mix_seconds.max(1e-9)).clamp(0.0, 1.0);
        let rise = |way: f64| (way.clamp(0.0, 1.0) * FRAC_PI_2).sin() as f32;
        let (old, new) = match lead.mix {
            MixKind::Bass => (rise(2.0 - way * 2.0), rise(way * 2.0)),
            _ => (rise(1.0 - way), rise(way)),
        };
        self.conductor.levels[lead.deck as usize] = old;
        self.conductor.levels[next.deck as usize] = new;
        match lead.mix {
            MixKind::Bass => {
                let swapped = way >= 0.5;
                self.set_band(lead.deck, Band::Low, if swapped { 0.0 } else { 1.0 });
                self.set_band(next.deck, Band::Low, if swapped { 1.0 } else { 0.0 });
            }
            MixKind::Filter => self.set_filter(lead.deck, way as f32),
            _ => {}
        }
    }

    fn hand_over(&mut self, lead: Part, next: Part) {
        self.deck_mut(lead.deck).pause();
        self.settle(next.deck);
        self.conductor.levels[next.deck as usize] = 1.0;
        self.conductor.lead = Some(next);
        self.conductor.next = None;
        self.conductor.mixing = false;
    }

    /// Takes the equaliser and the filter back to where they do nothing.
    fn settle(&mut self, deck: DeckId) {
        self.set_band(deck, Band::Low, 1.0);
        self.set_filter(deck, 0.0);
    }
}
