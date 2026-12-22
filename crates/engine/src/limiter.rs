//! Keeps the mix below clipping by turning it down just before each peak.

const CEILING: f32 = 0.966;
const LOOKAHEAD_SECONDS: f32 = 0.002;
const RELEASE_SECONDS: f32 = 0.15;

pub(crate) struct Limiter {
    /// Sound on its way out, and the gain that each frame of it needs.
    frames: Vec<[f32; 2]>,
    needed: Vec<f32>,
    /// Lowest recent gains. Their average is what is applied, so it moves smoothly.
    held: Vec<f32>,
    at: usize,
    release: f32,
    last: f32,
    /// Frames since the last loud one, and since the gain was last below 1.
    open_for: usize,
    settled_for: usize,
}

impl Limiter {
    pub fn new(sample_rate: f32) -> Limiter {
        let length = (sample_rate * LOOKAHEAD_SECONDS) as usize;
        Limiter {
            frames: vec![[0.0; 2]; length],
            needed: vec![1.0; length],
            held: vec![1.0; length],
            at: 0,
            release: 1.0 / (sample_rate * RELEASE_SECONDS),
            last: 1.0,
            open_for: 0,
            settled_for: length,
        }
    }

    pub fn run(&mut self, block: &mut [f32]) {
        let length = self.frames.len();
        for frame in block.chunks_exact_mut(2) {
            let peak = frame[0].abs().max(frame[1].abs());
            self.frames[self.at] = [frame[0], frame[1]];
            self.needed[self.at] = CEILING / peak.max(CEILING);
            self.open_for = if peak > CEILING { 0 } else { self.open_for + 1 };
            // Most music never gets here, so skip the search while nothing is loud.
            let idle = self.open_for > 2 * length && self.last == 1.0;
            let lowest = if idle { 1.0 } else { lowest(&self.needed) };
            self.last = lowest.min(self.last + (1.0 - self.last) * self.release + 1e-7);
            self.held[self.at] = self.last;
            self.settled_for = if self.last < 1.0 {
                0
            } else {
                self.settled_for + 1
            };
            let gain = if self.settled_for >= length {
                1.0
            } else {
                self.held.iter().sum::<f32>() / length as f32
            };
            self.at = (self.at + 1) % length;
            for (sample, delayed) in frame.iter_mut().zip(self.frames[self.at]) {
                *sample = (delayed * gain).clamp(-1.0, 1.0);
            }
        }
    }
}

fn lowest(gains: &[f32]) -> f32 {
    gains.iter().fold(1.0, |lowest, gain| gain.min(lowest))
}
