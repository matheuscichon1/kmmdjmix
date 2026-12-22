//! What a deck's sound goes through on its way to the mix.
use crate::filters::{Equaliser, Sweepable};
use crate::fx::Effects;

/// Twice as loud, or 6 dB.
const MAX_BAND: f32 = 2.0;
const GLIDE_SECONDS: f32 = 0.02;
const RETUNE_FRAMES: usize = 16;
/// The filter fades in over this first part of the knob's way.
const FILTER_FADE: f32 = 0.05;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Band {
    Low,
    Mid,
    High,
}

pub(crate) struct Channel {
    equaliser: Equaliser,
    bands: [f32; 3],
    band_targets: [f32; 3],
    filter: Sweepable,
    cut: f32,
    cut_target: f32,
    step: f32,
    pub effects: Effects,
}

impl Channel {
    pub fn new(sample_rate: f32) -> Channel {
        Channel {
            equaliser: Equaliser::new(sample_rate),
            bands: [1.0; 3],
            band_targets: [1.0; 3],
            filter: Sweepable::new(sample_rate),
            cut: 0.0,
            cut_target: 0.0,
            step: 1.0 / (sample_rate * GLIDE_SECONDS),
            effects: Effects::new(sample_rate),
        }
    }

    pub fn set_band(&mut self, band: Band, gain: f32) {
        self.band_targets[band as usize] = gain.clamp(0.0, MAX_BAND);
    }

    pub fn set_filter(&mut self, cut: f32) {
        self.cut_target = cut.clamp(-1.0, 1.0);
    }

    pub fn run(&mut self, block: &mut [f32]) {
        for (i, frame) in block.chunks_exact_mut(2).enumerate() {
            for (band, target) in self.bands.iter_mut().zip(self.band_targets) {
                *band += (target - *band).clamp(-self.step, self.step);
            }
            self.cut += (self.cut_target - self.cut).clamp(-self.step, self.step);
            if i % RETUNE_FRAMES == 0 {
                self.filter.tune(cutoff(self.cut));
            }
            let flat = self.equaliser.run([frame[0], frame[1]], self.bands);
            let (low, high) = self.filter.run(flat);
            let part = if self.cut < 0.0 { low } else { high };
            let wet = (self.cut.abs() / FILTER_FADE).min(1.0);
            for c in 0..2 {
                frame[c] = flat[c] + (part[c] - flat[c]) * wet;
            }
        }
    }
}

/// Left closes from the top down to 60 Hz, right from the bottom up to 10 kHz.
fn cutoff(cut: f32) -> f32 {
    if cut < 0.0 {
        20_000.0 * (60.0f32 / 20_000.0).powf(-cut)
    } else {
        20.0 * (10_000.0f32 / 20.0).powf(cut)
    }
}
