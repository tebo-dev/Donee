import type { Phase } from './timer';

// Start or resume audio inside the user's click, before the tab loses focus.
export function prepareChime(current: AudioContext | null) {
  try {
    const audio = current ?? new AudioContext();
    if (audio.state !== 'running') void audio.resume().catch(() => {});
    return audio;
  } catch {
    // The clock and its visual announcement also work without Web Audio.
    return null;
  }
}

export function playChime(audio: AudioContext, next: Phase) {
  // A soft electric-piano triad, falling into a break and rising back to focus.
  const notes =
    next === 'break' ? [659.25, 493.88, 392] : [392, 493.88, 659.25];
  const start = audio.currentTime;
  notes.forEach((frequency, index) => {
    const at = start + index * 0.18;
    // A slightly detuned overtone fades faster than the fundamental.
    for (const [ratio, peak, decay] of [
      [1, 0.16, 1.45],
      [2.005, 0.035, 0.45],
    ] as const) {
      const tone = audio.createOscillator();
      const envelope = audio.createGain();
      tone.frequency.value = frequency * ratio;
      envelope.gain.setValueAtTime(0, at);
      envelope.gain.linearRampToValueAtTime(peak, at + 0.018);
      envelope.gain.exponentialRampToValueAtTime(0.0001, at + decay);
      tone.connect(envelope).connect(audio.destination);
      tone.start(at);
      tone.stop(at + decay);
    }
  });
}
