/**
 * Synthesizes a warm, regal ~2.4s brass + chime triumphal fanfare using
 * the browser's native Web Audio API (zero external audio files).
 * Fails silently in headless, SSR, or muted environments without throwing.
 */

type BrowserAudioContextCtor = typeof AudioContext;

function getAudioContextConstructor(): BrowserAudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as Window & {
    AudioContext?: BrowserAudioContextCtor;
    webkitAudioContext?: BrowserAudioContextCtor;
  };
  return win.AudioContext ?? win.webkitAudioContext ?? null;
}

export function playEraAdvanceFanfare(): void {
  try {
    const AudioCtx = getAudioContextConstructor();
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }

    const now = ctx.currentTime + 0.03;

    // Master bus with warm low-pass filter for brass richness
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.22, now);
    masterGain.gain.setValueAtTime(0.22, now + 2.15);
    masterGain.gain.exponentialRampToValueAtTime(0.0001, now + 2.5);

    const brassFilter = ctx.createBiquadFilter();
    brassFilter.type = 'lowpass';
    brassFilter.frequency.setValueAtTime(1450, now);
    brassFilter.frequency.linearRampToValueAtTime(2200, now + 0.9);
    brassFilter.frequency.exponentialRampToValueAtTime(1200, now + 2.45);
    brassFilter.Q.setValueAtTime(1.1, now);

    brassFilter.connect(masterGain);
    masterGain.connect(ctx.destination);

    const scheduleBrassNote = (
      freq: number,
      startOffset: number,
      duration: number,
      peakGain: number,
    ) => {
      const start = now + startOffset;
      const end = start + duration;

      const noteGain = ctx.createGain();
      noteGain.gain.setValueAtTime(0.0001, start);
      noteGain.gain.linearRampToValueAtTime(peakGain, start + 0.035);
      noteGain.gain.setValueAtTime(peakGain * 0.85, Math.max(start + 0.05, end - 0.14));
      noteGain.gain.exponentialRampToValueAtTime(0.0001, end);

      // Warm sawtooth brass body
      const saw = ctx.createOscillator();
      saw.type = 'sawtooth';
      saw.frequency.setValueAtTime(freq, start);

      // Mellow triangle reinforcement (slight detune for ensemble warmth)
      const tri = ctx.createOscillator();
      tri.type = 'triangle';
      tri.frequency.setValueAtTime(freq * 1.0025, start);

      const sawGain = ctx.createGain();
      sawGain.gain.setValueAtTime(0.55, start);
      const triGain = ctx.createGain();
      triGain.gain.setValueAtTime(0.65, start);

      saw.connect(sawGain);
      tri.connect(triGain);
      sawGain.connect(noteGain);
      triGain.connect(noteGain);
      noteGain.connect(brassFilter);

      saw.start(start);
      tri.start(start);
      saw.stop(end + 0.02);
      tri.stop(end + 0.02);
    };

    const scheduleChime = (freq: number, startOffset: number, duration: number, peakGain: number) => {
      const start = now + startOffset;
      const end = start + duration;

      const chimeGain = ctx.createGain();
      chimeGain.gain.setValueAtTime(0.0001, start);
      chimeGain.gain.linearRampToValueAtTime(peakGain, start + 0.015);
      chimeGain.gain.exponentialRampToValueAtTime(0.0001, end);

      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      osc.connect(chimeGain);
      chimeGain.connect(masterGain);

      osc.start(start);
      osc.stop(end + 0.02);
    };

    // Heroic rising arpeggio: C4 -> G4 -> C5 -> E5
    scheduleBrassNote(261.63, 0.0, 0.28, 0.42);
    scheduleBrassNote(392.0, 0.19, 0.28, 0.45);
    scheduleBrassNote(523.25, 0.38, 0.3, 0.48);
    scheduleBrassNote(659.25, 0.58, 0.32, 0.5);

    // Resolved triumphant C-major fanfare chord (C4, G4, C5, E5, G5)
    scheduleBrassNote(261.63, 0.84, 1.62, 0.34);
    scheduleBrassNote(392.0, 0.84, 1.62, 0.3);
    scheduleBrassNote(523.25, 0.84, 1.62, 0.36);
    scheduleBrassNote(659.25, 0.84, 1.62, 0.32);
    scheduleBrassNote(783.99, 0.84, 1.62, 0.4);

    // Sparkling ceremonial chime overtones on resolution
    scheduleChime(1046.5, 0.85, 1.55, 0.22); // C6
    scheduleChime(1567.98, 0.94, 1.45, 0.14); // G6

    // Cleanly release AudioContext after fanfare finishes
    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 2800);
  } catch {
    // Never break gameplay if Web Audio is unavailable or blocked
  }
}
