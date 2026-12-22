//! Filters the mixer is built from. Stereo, one state per channel.
use std::f32::consts::{FRAC_1_SQRT_2, PI};

/// Without this, a fading tail ends in numbers so small that they slow the computer down.
pub(crate) fn settle(x: f32) -> f32 {
    if x.abs() < 1e-15 {
        0.0
    } else {
        x
    }
}

#[derive(Clone, Copy)]
enum Kind {
    Low,
    High,
    AllPass,
}

/// Second-order Butterworth section.
#[derive(Clone, Copy)]
struct Section {
    b: [f32; 3],
    a: [f32; 2],
    state: [[f32; 2]; 2],
}

impl Section {
    fn new(kind: Kind, hz: f32, sample_rate: f32) -> Section {
        let w = 2.0 * PI * hz / sample_rate;
        let (sin, cos) = w.sin_cos();
        let alpha = sin * FRAC_1_SQRT_2;
        let b = match kind {
            Kind::Low => [(1.0 - cos) / 2.0, 1.0 - cos, (1.0 - cos) / 2.0],
            Kind::High => [(1.0 + cos) / 2.0, -1.0 - cos, (1.0 + cos) / 2.0],
            Kind::AllPass => [1.0 - alpha, -2.0 * cos, 1.0 + alpha],
        };
        let a0 = 1.0 + alpha;
        Section {
            b: b.map(|x| x / a0),
            a: [-2.0 * cos / a0, (1.0 - alpha) / a0],
            state: [[0.0; 2]; 2],
        }
    }

    fn run(&mut self, frame: [f32; 2]) -> [f32; 2] {
        let mut out = [0.0; 2];
        for ((x, y), z) in frame.into_iter().zip(&mut out).zip(&mut self.state) {
            *y = self.b[0] * x + z[0];
            z[0] = settle(self.b[1] * x - self.a[0] * *y + z[1]);
            z[1] = settle(self.b[2] * x - self.a[1] * *y);
        }
        out
    }
}

const LOW_HZ: f32 = 250.0;
const HIGH_HZ: f32 = 2500.0;

/// Splits the sound in three bands that add up to it again, and weighs each.
pub(crate) struct Equaliser {
    low: [Section; 3],
    above: [Section; 2],
    mid: [Section; 2],
    high: [Section; 2],
}

impl Equaliser {
    pub fn new(sample_rate: f32) -> Equaliser {
        let section = |kind, hz| Section::new(kind, hz, sample_rate);
        Equaliser {
            // The all-pass delays the bass as much as the upper split delays the rest.
            low: [
                section(Kind::Low, LOW_HZ),
                section(Kind::Low, LOW_HZ),
                section(Kind::AllPass, HIGH_HZ),
            ],
            above: [section(Kind::High, LOW_HZ); 2],
            mid: [section(Kind::Low, HIGH_HZ); 2],
            high: [section(Kind::High, HIGH_HZ); 2],
        }
    }

    pub fn run(&mut self, frame: [f32; 2], gains: [f32; 3]) -> [f32; 2] {
        let through = |sections: &mut [Section], frame| {
            sections.iter_mut().fold(frame, |frame, s| s.run(frame))
        };
        let low = through(&mut self.low, frame);
        let above = through(&mut self.above, frame);
        let mid = through(&mut self.mid, above);
        let high = through(&mut self.high, above);
        [0, 1].map(|c| low[c] * gains[0] + mid[c] * gains[1] + high[c] * gains[2])
    }
}

/// A filter whose frequency may move all the time.
pub(crate) struct Sweepable {
    sample_rate: f32,
    g: f32,
    state: [[f32; 2]; 2],
}

/// A little resonance, as DJ mixers have.
const DAMPING: f32 = 1.0;

impl Sweepable {
    pub fn new(sample_rate: f32) -> Sweepable {
        Sweepable {
            sample_rate,
            g: 0.1,
            state: [[0.0; 2]; 2],
        }
    }

    pub fn tune(&mut self, hz: f32) {
        self.g = (PI * (hz / self.sample_rate).clamp(0.0004, 0.45)).tan();
    }

    /// The low and the high part.
    pub fn run(&mut self, frame: [f32; 2]) -> ([f32; 2], [f32; 2]) {
        let g = self.g;
        let scale = 1.0 / (1.0 + g * (g + DAMPING));
        let (mut lows, mut highs) = ([0.0; 2], [0.0; 2]);
        for c in 0..2 {
            let [band_state, low_state] = &mut self.state[c];
            let high = (frame[c] - (g + DAMPING) * *band_state - *low_state) * scale;
            let band = g * high + *band_state;
            let low = g * band + *low_state;
            *band_state = settle(g * high + band);
            *low_state = settle(g * band + low);
            lows[c] = low;
            highs[c] = high;
        }
        (lows, highs)
    }
}
