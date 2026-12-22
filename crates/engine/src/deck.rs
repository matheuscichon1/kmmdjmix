use std::ops::Range;
use timestretch::{
    Parameters, PitchRatio, PreparedSession, ProcessStatus, RatioConstraint, SessionConfig,
    SourceAccess, StreamSession, TempoRate,
};

pub(crate) const MIN_TEMPO: f64 = 0.5;
pub(crate) const MAX_TEMPO: f64 = 1.5;
const MAX_SEMITONES: f64 = 12.0;

/// Frames rendered per slice. Matches the size of a browser audio block.
const SLICE: usize = 128;
/// Audio kept ready, so that heavy stretcher stages never land in one slice.
const READY_FRAMES: usize = 1024;
/// Stretcher stages allowed per slice in real time.
const REALTIME_STAGES: usize = 8;
const RAMP_SECONDS: f32 = 0.005;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RenderMode {
    /// Bounded work per call. May underrun.
    Realtime,
    /// Does whatever work is needed. Never underruns.
    Offline,
}

/// Constant-tempo beat grid. `first_beat` is in seconds.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Grid {
    pub bpm: f64,
    pub first_beat: f64,
}

/// One track playing at an independent tempo and pitch.
pub struct Deck {
    sample_rate: f64,
    mode: RenderMode,
    session: StreamSession,
    /// Interleaved stereo source.
    samples: Vec<f32>,
    loaded: bool,
    playing: bool,
    tempo: f64,
    key_lock: bool,
    semitones: f64,
    parameters_changed: bool,
    grid: Option<Grid>,
    /// Frames of silence left before a scheduled entry.
    hold: usize,
    /// The stretcher is refilling after a seek; silence is expected.
    priming: bool,
    underruns: u32,
    ramp: Ramp,
    scratch: Vec<f32>,
}

impl Deck {
    /// Allocates everything the deck needs except the track itself.
    pub fn new(sample_rate: u32, mode: RenderMode) -> Deck {
        // One session serves every track: its source never "ends", and the deck
        // feeds silence past the end. Loading is then a seek, not a preparation.
        let session = PreparedSession::new(SessionConfig {
            source_sample_rate: sample_rate,
            output_sample_rate: sample_rate,
            channels: 2,
            source_access: SourceAccess::Seekable,
            source_frames: None,
            ..SessionConfig::default()
        })
        .expect("sample rate must be between 32 and 192 kHz")
        .activate();
        Deck {
            sample_rate: sample_rate as f64,
            mode,
            session,
            samples: Vec::new(),
            loaded: false,
            playing: false,
            tempo: 1.0,
            key_lock: true,
            semitones: 0.0,
            parameters_changed: true,
            grid: None,
            hold: 0,
            priming: true,
            underruns: 0,
            ramp: Ramp::new(sample_rate as f32 * RAMP_SECONDS),
            scratch: vec![0.0; 8192],
        }
    }

    /// Unloads the current track and reserves room for `frames` stereo frames.
    pub fn begin_track(&mut self, frames: usize) {
        self.pause();
        self.loaded = false;
        self.grid = None;
        self.samples = Vec::new();
        self.samples.reserve_exact(frames * 2);
    }

    /// Appends interleaved stereo. Anything beyond the reserved size is dropped.
    pub fn push_samples(&mut self, interleaved: &[f32]) {
        let room = self.samples.capacity() - self.samples.len();
        let n = interleaved.len().min(room) / 2 * 2;
        let finite = |x: &f32| if x.is_finite() { *x } else { 0.0 };
        self.samples.extend(interleaved[..n].iter().map(finite));
    }

    pub fn finish_track(&mut self) {
        self.loaded = !self.samples.is_empty();
        self.underruns = 0;
        self.seek(0.0);
    }

    pub fn is_loaded(&self) -> bool {
        self.loaded
    }

    pub fn play(&mut self) {
        if self.loaded && !self.playing && self.position() < self.duration() {
            self.playing = true;
            self.ramp.restart();
        }
    }

    pub fn pause(&mut self) {
        if self.playing {
            self.playing = false;
            self.ramp.restart();
        }
    }

    pub fn is_playing(&self) -> bool {
        self.playing
    }

    /// Moves to `seconds`, limited to the track.
    pub fn seek(&mut self, seconds: f64) {
        let frame = (seconds * self.sample_rate).round() as i64; // NaN becomes 0
        let frame = frame.clamp(0, self.frames() as i64) as u64;
        self.ramp.restart();
        self.hold = 0;
        self.priming = true;
        self.restart_session(frame);
        if self.parameters_changed {
            // A seek lands using the parameters already in force, so put the new
            // ones in force first. The session applies them before asking for audio.
            self.schedule_parameters();
            self.session.advance(1);
            self.restart_session(frame);
        }
    }

    /// Seeks, then waits so that `seconds` is heard exactly `delay` frames from
    /// now. Needs enough delay for the stretcher to refill, about 110 ms.
    pub(crate) fn seek_after(&mut self, seconds: f64, delay: usize) {
        self.seek(seconds);
        self.hold = delay;
    }

    /// Where a playing deck will be `frames` from now.
    pub(crate) fn position_after(&self, frames: usize) -> f64 {
        let moving = frames.saturating_sub(self.hold) as f64;
        self.position() + moving * self.tempo / self.sample_rate
    }

    pub(crate) fn grid(&self) -> Option<Grid> {
        self.grid
    }

    pub(crate) fn set_grid(&mut self, grid: Option<Grid>) {
        self.grid = grid;
    }

    fn restart_session(&mut self, frame: u64) {
        if self.session.seek(frame).is_err() {
            self.playing = false;
        }
    }

    /// 1.0 is the original tempo.
    pub fn set_tempo(&mut self, rate: f64) {
        if rate.is_finite() {
            self.tempo = rate.clamp(MIN_TEMPO, MAX_TEMPO);
            self.parameters_changed = true;
        }
    }

    pub fn tempo(&self) -> f64 {
        self.tempo
    }

    pub fn set_key_lock(&mut self, on: bool) {
        self.key_lock = on;
        self.parameters_changed = true;
    }

    pub fn set_semitones(&mut self, semitones: f64) {
        if semitones.is_finite() {
            self.semitones = semitones.clamp(-MAX_SEMITONES, MAX_SEMITONES);
            self.parameters_changed = true;
        }
    }

    /// Where the listener is in the track, in seconds.
    pub fn position(&self) -> f64 {
        (self.session.position() / self.sample_rate).min(self.duration())
    }

    pub fn duration(&self) -> f64 {
        self.frames() as f64 / self.sample_rate
    }

    /// Slices that had to be silent because the stretcher fell behind.
    pub fn underruns(&self) -> u32 {
        self.underruns
    }

    /// Writes interleaved stereo.
    pub fn render(&mut self, out: &mut [f32]) {
        for slice in out.chunks_mut(SLICE * 2) {
            self.render_slice(slice);
        }
    }

    fn render_slice(&mut self, out: &mut [f32]) {
        out.fill(0.0);
        if self.loaded {
            self.prepare_ahead();
        }
        let (mut start, mut live) = (0, 0);
        if self.playing {
            start = self.hold.min(out.len() / 2);
            self.hold -= start;
            live = self.take_output(&mut out[start * 2..]);
            if start + live < out.len() / 2 && !self.priming {
                self.underruns = self.underruns.saturating_add(1);
            }
            self.priming &= live == 0;
            if self.position() >= self.duration() {
                self.playing = false;
            }
        }
        self.ramp.apply(out, start..start + live);
    }

    fn take_output(&mut self, out: &mut [f32]) -> usize {
        let Ok(stamp) = self.session.read_output(out) else {
            return 0;
        };
        if let Ok(receipt) = stamp.consumed(stamp.frames) {
            let _ = self.session.acknowledge(receipt);
        }
        stamp.frames
    }

    /// Runs the stretcher until enough audio is ready or the work limit is hit.
    /// Also runs while paused, so that play starts at once.
    fn prepare_ahead(&mut self) {
        if self.parameters_changed {
            self.schedule_parameters();
        }
        let mut stages = 0;
        while self.session.output_ready() < READY_FRAMES
            && (self.mode == RenderMode::Offline || stages < REALTIME_STAGES)
        {
            let report = self.session.advance(1);
            while self.session.next_applied().is_some() {}
            match report.status {
                ProcessStatus::NeedSource => {
                    if !self.supply_source() {
                        break;
                    }
                }
                ProcessStatus::Priming | ProcessStatus::Progress => stages += 1,
                _ => break,
            }
        }
    }

    fn supply_source(&mut self) -> bool {
        let Some(request) = self.session.source_request() else {
            return false;
        };
        let wanted = (request.frames * 2).min(self.scratch.len());
        let start = (request.start_frame as usize * 2).min(self.samples.len());
        let available = wanted.min(self.samples.len() - start);
        self.scratch[..available].copy_from_slice(&self.samples[start..start + available]);
        self.scratch[available..wanted].fill(0.0);
        self.session
            .supply(request, &self.scratch[..wanted])
            .is_ok()
    }

    fn schedule_parameters(&mut self) {
        let follow = if self.key_lock { 1.0 } else { self.tempo };
        let pitch = follow * 2f64.powf(self.semitones / 12.0);
        let (Ok(tempo), Ok(pitch)) = (TempoRate::new(self.tempo), PitchRatio::new(pitch)) else {
            return;
        };
        // PreserveDuration keeps the tempo exact. The default rounds it, and two
        // synced decks would drift apart.
        let parameters = Parameters {
            tempo,
            pitch,
            constraint: RatioConstraint::PreserveDuration,
        };
        let now = self.session.commit_horizon();
        // On a full queue the flag stays set and the next slice tries again.
        self.parameters_changed = self.session.schedule(0, now, parameters).is_err();
    }

    fn frames(&self) -> usize {
        self.samples.len() / 2
    }
}

/// Removes clicks: glides from the last frame heard to silence, while new audio
/// rises from silence as soon as there is any.
struct Ramp {
    step: f32,
    last: [f32; 2],
    from: [f32; 2],
    falling: f32,
    rising: f32,
}

impl Ramp {
    fn new(frames: f32) -> Ramp {
        Ramp {
            step: 1.0 / frames,
            last: [0.0; 2],
            from: [0.0; 2],
            falling: 0.0,
            rising: 0.0,
        }
    }

    fn restart(&mut self) {
        self.from = self.last;
        self.falling = 1.0;
        self.rising = 0.0;
    }

    /// `live` is the range of frames in `out` that hold track audio.
    fn apply(&mut self, out: &mut [f32], live: Range<usize>) {
        for (i, frame) in out.chunks_exact_mut(2).enumerate() {
            if live.contains(&i) {
                self.rising = (self.rising + self.step).min(1.0);
            } else if self.rising > 0.0 {
                self.restart();
            }
            self.falling = (self.falling - self.step).max(0.0);
            for (channel, sample) in frame.iter_mut().enumerate() {
                *sample = *sample * self.rising + self.from[channel] * self.falling;
                self.last[channel] = *sample;
            }
        }
    }
}
