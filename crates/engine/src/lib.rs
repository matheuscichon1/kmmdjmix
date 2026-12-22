//! Audio engine for kmmdjmix. Knows nothing about browsers or screens: it takes
//! commands and decoded audio, and returns samples and state.
#![forbid(unsafe_code)]

mod channel;
mod deck;
mod engine;
mod filters;
mod fx;
mod limiter;
mod set;
mod timeline;

pub use channel::Band;
pub use deck::{Deck, Grid, RenderMode};
pub use engine::{Command, CommandError, DeckId, Engine, Meters};
pub use fx::Fx;
pub use set::{MixKind, Part, SetPhase, SetState};
