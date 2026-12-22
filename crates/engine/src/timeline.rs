//! Which part of the track plays when. The stretcher reads one endless line of
//! frames; loops and jumps are splices on that line, so it never has to stop.
use std::collections::VecDeque;

/// Splices the deck can have prepared but not yet played.
const MAX_SPLICES: usize = 64;
/// Frames over which the sound before a splice fades into the sound after it.
const FADE: u64 = 240;

#[derive(Clone, Copy)]
struct Splice {
    /// Frame on the line where this part starts.
    at: u64,
    /// Track frame heard there.
    source: i64,
    /// Track frame that would have been heard there without the splice.
    instead_of: i64,
}

impl Splice {
    fn source_at(&self, line: f64) -> f64 {
        self.source as f64 + line - self.at as f64
    }
}

pub(crate) struct Timeline {
    splices: VecDeque<Splice>,
    /// Track frames, end excluded.
    looping: Option<(i64, i64)>,
}

impl Timeline {
    pub fn new() -> Timeline {
        let mut splices = VecDeque::with_capacity(MAX_SPLICES);
        splices.push_back(Splice {
            at: 0,
            source: 0,
            instead_of: 0,
        });
        Timeline {
            splices,
            looping: None,
        }
    }

    /// Line and track are the same again.
    pub fn restart(&mut self) {
        let looping = self.looping;
        *self = Timeline {
            splices: std::mem::take(&mut self.splices),
            looping,
        };
        self.splices.clear();
        self.splices.push_back(Splice {
            at: 0,
            source: 0,
            instead_of: 0,
        });
    }

    pub fn looping(&self) -> Option<(i64, i64)> {
        self.looping
    }

    pub fn set_loop(&mut self, looping: Option<(i64, i64)>) {
        self.looping = looping;
    }

    /// Track frame at a point of the line.
    pub fn source_at(&self, line: f64) -> f64 {
        let part = self.splices.iter().rev().find(|s| s.at as f64 <= line);
        part.unwrap_or(&self.splices[0]).source_at(line)
    }

    /// From `at` on, the track plays from `source`.
    pub fn splice(&mut self, at: u64, source: i64) {
        let instead_of = self.source_at(at as f64) as i64;
        if self.splices.len() == MAX_SPLICES {
            self.splices.pop_front();
        }
        self.splices.push_back(Splice {
            at,
            source,
            instead_of,
        });
    }

    /// Forgets the splices that were already heard.
    pub fn heard(&mut self, line: f64) {
        while self.splices.len() > 1 && self.splices[1].at as f64 <= line {
            self.splices.pop_front();
        }
    }

    /// Writes the line from `start` on, as interleaved stereo.
    pub fn read(&mut self, start: u64, track: &[f32], out: &mut [f32]) {
        for (line, frame) in (start..).zip(out.chunks_exact_mut(2)) {
            let mut part = self.part(line);
            if let Some((from, to)) = self.looping {
                let source = part.source + (line - part.at) as i64;
                if source >= to {
                    self.splice(line, from + (source - from) % (to - from));
                    part = self.part(line);
                }
            }
            let since = line.saturating_sub(part.at);
            let now = frame_of(track, part.source + since as i64);
            if since < FADE && part.at > 0 {
                let before = frame_of(track, part.instead_of + since as i64);
                let mix = since as f32 / FADE as f32;
                for (i, sample) in frame.iter_mut().enumerate() {
                    *sample = before[i] + (now[i] - before[i]) * mix;
                }
            } else {
                frame.copy_from_slice(&now);
            }
        }
    }

    fn part(&self, line: u64) -> Splice {
        let part = self.splices.iter().rev().find(|s| s.at <= line);
        *part.unwrap_or(&self.splices[0])
    }
}

/// Silence outside the track.
fn frame_of(track: &[f32], frame: i64) -> [f32; 2] {
    let at = usize::try_from(frame).unwrap_or(usize::MAX / 4) * 2;
    match track.get(at..at + 2) {
        Some(frame) => [frame[0], frame[1]],
        None => [0.0; 2],
    }
}
