//! Plain C functions for a Web Worker. Used from one thread, one track at a time.

use crate::{analyse, follow};

/// Bpm, first beat, steady, key, key confidence, LUFS, true peak. NaN is "unknown".
const RESULT_LEN: usize = 7;

#[derive(Default)]
pub struct Job {
    samples: Vec<f32>,
    result: [f64; RESULT_LEN],
    beats: Vec<f64>,
}

/// Room for `len` interleaved stereo samples. Free it with `job_free`.
#[no_mangle]
pub extern "C" fn job_new(len: usize) -> *mut Job {
    Box::into_raw(Box::new(Job {
        samples: vec![0.0; len],
        ..Job::default()
    }))
}

/// # Safety
/// `job` must come from `job_new` and not have been freed.
#[no_mangle]
pub unsafe extern "C" fn job_samples(job: *mut Job) -> *mut f32 {
    (*job).samples.as_mut_ptr()
}

/// # Safety
/// `job` must come from `job_new` and not have been freed.
#[no_mangle]
pub unsafe extern "C" fn job_run(job: *mut Job, sample_rate: u32) -> *const f64 {
    let job = &mut *job;
    let found = analyse(&job.samples, sample_rate);
    job.result = [
        found.bpm.unwrap_or(f64::NAN),
        found.first_beat,
        found.steady as u8 as f64,
        found.key.map_or(f64::NAN, f64::from),
        found.key_confidence,
        found.lufs.unwrap_or(f64::NAN),
        found.true_peak,
    ];
    job.result.as_ptr()
}

/// Follows the beat, and says how many there are. 0 is "no clear beat".
///
/// # Safety
/// `job` must come from `job_new` and not have been freed.
#[no_mangle]
pub unsafe extern "C" fn job_follow(job: *mut Job, sample_rate: u32, bpm: f64) -> usize {
    let job = &mut *job;
    job.beats = follow(&job.samples, sample_rate, bpm).unwrap_or_default();
    job.beats.len()
}

/// Seconds of each beat that `job_follow` found.
///
/// # Safety
/// `job` must come from `job_new` and not have been freed.
#[no_mangle]
pub unsafe extern "C" fn job_beats(job: *const Job) -> *const f64 {
    (*job).beats.as_ptr()
}

/// # Safety
/// `job` must come from `job_new` and not have been freed.
#[no_mangle]
pub unsafe extern "C" fn job_free(job: *mut Job) {
    drop(Box::from_raw(job));
}
