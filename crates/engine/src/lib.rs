//! Audio engine for kmmdjmix. Knows nothing about browsers or screens: it takes
//! commands and decoded audio, and returns samples and state.
#![forbid(unsafe_code)]

mod deck;
mod engine;

pub use deck::{Deck, Grid, RenderMode};
pub use engine::{Command, CommandError, DeckId, Engine};
