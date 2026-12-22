//! Effects after the fader, so that an echo rings on when the fader closes.
use crate::filters::{settle, Sweepable};
use std::f32::consts::TAU;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Fx {
    Echo,
    Reverb,
    /// A filter that opens and closes with the beat.
    Sweep,
}

pub(crate) const MIN_BEATS: f32 = 0.125;
pub(crate) const MAX_BEATS: f32 = 32.0;
const MAX_ECHO_SECONDS: f32 = 2.0;
const ECHO_FEEDBACK: f32 = 0.6;
/// The time an unused effect keeps running, so that its tail can end.
const TAIL_SECONDS: f32 = 10.0;
const GLIDE_SECONDS: f32 = 0.02;
const RETUNE_FRAMES: usize = 16;

pub(crate) struct Effects {
    sample_rate: f32,
    pub kind: Fx,
    pub beats: f32,
    pub amount: f32,
    /// How much each effect hears now, gliding to `amount` or to nothing.
    sends: [f32; 3],
    /// Frames each effect still has to run for its tail.
    tails: [usize; 3],
    echo: Echo,
    reverb: Reverb,
    sweep: Sweepable,
    tuned: usize,
}

impl Effects {
    pub fn new(sample_rate: f32) -> Effects {
        Effects {
            sample_rate,
            kind: Fx::Echo,
            beats: 1.0,
            amount: 0.0,
            sends: [0.0; 3],
            tails: [0; 3],
            echo: Echo::new(sample_rate),
            reverb: Reverb::new(sample_rate),
            sweep: Sweepable::new(sample_rate),
            tuned: 0,
        }
    }

    /// `beat` is where the deck is, in beats; `beat_seconds` how long one lasts.
    pub fn run(&mut self, block: &mut [f32], beat: f64, beat_seconds: f32) {
        let step = 1.0 / (self.sample_rate * GLIDE_SECONDS);
        let delay = (self.beats * beat_seconds).min(MAX_ECHO_SECONDS) * self.sample_rate;
        for (i, frame) in block.chunks_exact_mut(2).enumerate() {
            for fx in [Fx::Echo, Fx::Reverb, Fx::Sweep] {
                let n = fx as usize;
                let target = if self.kind == fx { self.amount } else { 0.0 };
                self.sends[n] += (target - self.sends[n]).clamp(-step, step);
                if self.sends[n] > 0.0 {
                    self.tails[n] = (TAIL_SECONDS * self.sample_rate) as usize;
                }
            }
            let dry = [frame[0], frame[1]];
            let mut out = dry;
            if self.tails[Fx::Sweep as usize] > 0 {
                self.tails[Fx::Sweep as usize] -= 1;
                let amount = self.sends[Fx::Sweep as usize];
                if self.tuned == 0 {
                    let now = beat as f32 + i as f32 / (beat_seconds * self.sample_rate);
                    let closed = 0.5 + 0.5 * (TAU * (now / self.beats).fract()).cos();
                    self.sweep
                        .tune(18_000.0 * 2f32.powf(-6.5 * amount * closed));
                    self.tuned = RETUNE_FRAMES;
                }
                self.tuned -= 1;
                let (low, _) = self.sweep.run(dry);
                let wet = (amount * 10.0).min(1.0);
                out = [0, 1].map(|c| dry[c] + (low[c] - dry[c]) * wet);
            }
            if self.tails[Fx::Echo as usize] > 0 {
                self.tails[Fx::Echo as usize] -= 1;
                let heard = self.echo.run(dry, self.sends[Fx::Echo as usize], delay);
                out = [0, 1].map(|c| out[c] + heard[c]);
            }
            if self.tails[Fx::Reverb as usize] > 0 {
                self.tails[Fx::Reverb as usize] -= 1;
                let send = self.sends[Fx::Reverb as usize];
                let heard = self.reverb.run((dry[0] + dry[1]) * send);
                out = [0, 1].map(|c| out[c] + heard[c]);
            }
            frame.copy_from_slice(&out);
        }
    }
}

struct Echo {
    line: Vec<[f32; 2]>,
    at: usize,
    /// Glides, so that a new time bends the echo instead of cutting it.
    delay: f32,
}

impl Echo {
    fn new(sample_rate: f32) -> Echo {
        Echo {
            line: vec![[0.0; 2]; (sample_rate * MAX_ECHO_SECONDS) as usize + 2],
            at: 0,
            delay: 0.0,
        }
    }

    fn run(&mut self, input: [f32; 2], send: f32, delay: f32) -> [f32; 2] {
        if self.delay == 0.0 {
            self.delay = delay;
        }
        self.delay += (delay - self.delay).clamp(-0.5, 0.5);
        let len = self.line.len();
        let whole = self.delay as usize;
        let part = self.delay - whole as f32;
        let read = |back: usize| self.line[(self.at + len - back) % len];
        let (near, far) = (read(whole), read((whole + 1).min(len - 1)));
        let heard = [0, 1].map(|c| near[c] + (far[c] - near[c]) * part);
        self.line[self.at] =
            [0, 1].map(|c| settle(input[c] * send * 0.7 + heard[c] * ECHO_FEEDBACK));
        self.at = (self.at + 1) % len;
        heard
    }
}

/// Lengths from the public-domain Freeverb, for 44.1 kHz.
const COMBS: [usize; 6] = [1116, 1188, 1277, 1356, 1422, 1491];
const ALL_PASSES: [usize; 3] = [556, 441, 341];
const SPREAD: usize = 23;
const REVERB_FEEDBACK: f32 = 0.84;
const REVERB_DAMPING: f32 = 0.3;
const REVERB_LEVEL: f32 = 0.03;

struct Reverb {
    combs: [[Line; COMBS.len()]; 2],
    all_passes: [[Line; ALL_PASSES.len()]; 2],
}

struct Line {
    samples: Vec<f32>,
    at: usize,
    damped: f32,
}

impl Reverb {
    fn new(sample_rate: f32) -> Reverb {
        let line = |length: usize, side: usize| Line {
            samples: vec![0.0; ((length + side * SPREAD) as f32 * sample_rate / 44_100.0) as usize],
            at: 0,
            damped: 0.0,
        };
        Reverb {
            combs: [0, 1].map(|side| COMBS.map(|length| line(length, side))),
            all_passes: [0, 1].map(|side| ALL_PASSES.map(|length| line(length, side))),
        }
    }

    fn run(&mut self, input: f32) -> [f32; 2] {
        [0, 1].map(|side| {
            let mut sum = 0.0;
            for comb in &mut self.combs[side] {
                let old = comb.samples[comb.at];
                comb.damped = settle(old + (comb.damped - old) * REVERB_DAMPING);
                comb.push(input + comb.damped * REVERB_FEEDBACK);
                sum += old;
            }
            for all_pass in &mut self.all_passes[side] {
                let old = all_pass.samples[all_pass.at];
                all_pass.push(sum + old * 0.5);
                sum = old - sum;
            }
            sum * REVERB_LEVEL
        })
    }
}

impl Line {
    fn push(&mut self, sample: f32) {
        self.samples[self.at] = settle(sample);
        self.at += 1;
        if self.at == self.samples.len() {
            self.at = 0;
        }
    }
}
