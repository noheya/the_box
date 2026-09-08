// Synthesized drum voices using the Web Audio API.
// No external samples — snare + cowbell metronome are fully synthesized.

type AudioCtx = AudioContext & { resume?: () => Promise<void> };

let ctx: AudioCtx | null = null;

function getCtx(): AudioCtx {
  if (!ctx) {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    ctx = new Ctor() as AudioCtx;
  }
  return ctx;
}

let noiseBuffer: AudioBuffer | null = null;
function getNoiseBuffer(audio: AudioCtx): AudioBuffer {
  if (!noiseBuffer) {
    const length = Math.floor(audio.sampleRate * 0.2);
    const buffer = audio.createBuffer(1, length, audio.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    noiseBuffer = buffer;
  }
  return noiseBuffer;
}

// Snare hit: tonal body + noise burst. Accents are louder with sharper attack.
export function playSnare(accent: boolean, when = 0) {
  const audio = getCtx();
  if (audio.resume) audio.resume();
  const time = audio.currentTime + Math.max(when, 0);

  const gain = accent ? 0.85 : 0.32;
  const attack = accent ? 0.001 : 0.002;
  const decay = accent ? 0.18 : 0.09;

  const osc = audio.createOscillator();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(accent ? 220 : 190, time);
  osc.frequency.exponentialRampToValueAtTime(120, time + decay);

  const oscGain = audio.createGain();
  oscGain.gain.setValueAtTime(0.0001, time);
  oscGain.gain.exponentialRampToValueAtTime(gain * 0.7, time + attack);
  oscGain.gain.exponentialRampToValueAtTime(0.0001, time + decay);

  osc.connect(oscGain).connect(audio.destination);
  osc.start(time);
  osc.stop(time + decay + 0.05);

  const noise = audio.createBufferSource();
  noise.buffer = getNoiseBuffer(audio);

  const noiseFilter = audio.createBiquadFilter();
  noiseFilter.type = 'highpass';
  noiseFilter.frequency.value = accent ? 1500 : 2200;

  const noiseGain = audio.createGain();
  const noiseDecay = accent ? 0.12 : 0.06;
  noiseGain.gain.setValueAtTime(0.0001, time);
  noiseGain.gain.exponentialRampToValueAtTime(gain * (accent ? 1.0 : 0.5), time + attack);
  noiseGain.gain.exponentialRampToValueAtTime(0.0001, time + noiseDecay);

  noise.connect(noiseFilter).connect(noiseGain).connect(audio.destination);
  noise.start(time);
  noise.stop(time + noiseDecay + 0.05);
}

// Cowbell: dual-tone square oscillators through a bandpass filter for a
// metallic, resonant decay. Downbeat = high pitch, beats 2-4 = low pitch.
export function playCowbell(downbeat: boolean, when = 0) {
  const audio = getCtx();
  if (audio.resume) audio.resume();
  const time = audio.currentTime + Math.max(when, 0);

  const fund = downbeat ? 1600 : 800;
  const partial = downbeat ? 2400 : 1200;

  const osc1 = audio.createOscillator();
  osc1.type = 'square';
  osc1.frequency.value = fund;

  const osc2 = audio.createOscillator();
  osc2.type = 'square';
  osc2.frequency.value = partial;

  const filter = audio.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = fund * 2.2;
  filter.Q.value = 4;

  const gain = audio.createGain();
  const attack = 0.001;
  const decay = downbeat ? 0.35 : 0.28;
  const peak = downbeat ? 0.55 : 0.4;
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(peak, time + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + decay);

  osc1.connect(filter);
  osc2.connect(filter);
  filter.connect(gain).connect(audio.destination);

  osc1.start(time);
  osc1.stop(time + decay + 0.05);
  osc2.start(time);
  osc2.stop(time + decay + 0.05);
}

// Bass note: low sine/triangle with controlled attack, sustain, and decay.
// Contrasts clearly with snare (noisy) and cowbell (metallic).
export function playBass(midi: number, velocity: number, durationSec: number, when = 0) {
  const audio = getCtx();
  if (audio.resume) audio.resume();
  const time = audio.currentTime + Math.max(when, 0);

  const freq = 440 * Math.pow(2, (midi - 69) / 12);

  const osc = audio.createOscillator();
  osc.type = 'triangle';
  osc.frequency.value = freq;

  // Sub oscillator one octave below for body
  const sub = audio.createOscillator();
  sub.type = 'sine';
  sub.frequency.value = freq / 2;

  const filter = audio.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 600;
  filter.Q.value = 2;

  const gain = audio.createGain();
  const attack = 0.008;
  const sustain = Math.min(durationSec * 0.7, 0.3);
  const release = 0.15;
  const peak = Math.max(0.05, Math.min(velocity, 1)) * 0.7;

  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(peak, time + attack);
  gain.gain.setValueAtTime(peak, time + attack + sustain);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + attack + sustain + release);

  osc.connect(filter);
  sub.connect(filter);
  filter.connect(gain).connect(audio.destination);

  const totalDur = attack + sustain + release + 0.02;
  osc.start(time);
  osc.stop(time + totalDur);
  sub.start(time);
  sub.stop(time + totalDur);
}

export function resumeAudio() {
  const audio = getCtx();
  if (audio.resume) audio.resume();
}

export { getCtx };
