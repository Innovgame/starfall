import type { SoundEngineAPI } from '../contracts';
import type { AudioReactiveData } from '../types';
import { TRACKS, type MusicTrack } from '../config/tracks';

type WebkitAudioWindow = Window & {
  webkitAudioContext?: typeof AudioContext;
};

const SCHEDULER_INTERVAL_MS = 40;
const SCHEDULE_AHEAD_SEC = 0.15;
const PENTATONIC_MIDI = [72, 74, 76, 79, 81, 84, 86, 88, 91];

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export class SoundEngine implements SoundEngineAPI {
  private ctx: AudioContext | null = null;
  private dryBus: GainNode | null = null;
  private reverbSend: GainNode | null = null;
  private convolver: ConvolverNode | null = null;
  private wetGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private freqData: Uint8Array<ArrayBuffer> | null = null;

  private enabled = false;
  private playing = false;
  private disposed = false;
  private trackIndex = 0;

  private schedulerTimer: number | null = null;
  private loopOriginTime = 0;
  private lastScheduledBeat = -0.001;

  // Smoothed reactive FFT state
  private smoothBass = 0.05;
  private smoothMid = 0.05;
  private smoothTreble = 0.05;
  private smoothEnergy = 0.05;
  private avgBass = 0.08;
  private beatImpulse = 0;
  private lastReactiveMs = 0;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public isPlaying(): boolean {
    return this.enabled && this.playing && this.ctx?.state === 'running';
  }

  public async toggle(): Promise<boolean> {
    if (this.enabled) {
      this.disable();
      return false;
    }
    return this.enable();
  }

  public async enable(): Promise<boolean> {
    if (this.disposed) return false;
    this.ensureGraph();
    if (!this.ctx || !this.masterGain) return false;

    this.enabled = true;

    try {
      if (this.ctx.state !== 'running') {
        await this.ctx.resume();
      }
    } catch {
      // Autoplay unlock may still require a subsequent direct user gesture.
    }

    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
    this.masterGain.gain.linearRampToValueAtTime(0.82, now + 0.35);

    this.startSequencer();
    return this.ctx.state === 'running';
  }

  public disable(): void {
    this.enabled = false;
    this.stopSequencer();

    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
      this.masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.22);
    }
  }

  public nextTrack(): { title: string; subtitle: string } {
    return this.selectTrack((this.trackIndex + 1) % TRACKS.length);
  }

  public selectTrack(index: number): { title: string; subtitle: string } {
    this.trackIndex = ((index % TRACKS.length) + TRACKS.length) % TRACKS.length;
    if (this.enabled && this.ctx) {
      this.loopOriginTime = this.ctx.currentTime + 0.08;
      this.lastScheduledBeat = -0.001;
      if (!this.playing) {
        this.startSequencer();
      }
    }
    return this.getCurrentTrackInfo();
  }

  public getTrackIndex(): number {
    return this.trackIndex;
  }

  public getTracks(): ReadonlyArray<{ id: string; title: string; subtitle: string }> {
    return TRACKS.map(({ id, title, subtitle }) => ({ id, title, subtitle }));
  }

  public getCurrentTrackInfo(): { title: string; subtitle: string } {
    const track = TRACKS[this.trackIndex] ?? TRACKS[0];
    return { title: track.title, subtitle: track.subtitle };
  }

  public getReactiveData(): AudioReactiveData {
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const dtSec = this.lastReactiveMs > 0 ? clamp((nowMs - this.lastReactiveMs) * 0.001, 0.004, 0.1) : 0.016;
    this.lastReactiveMs = nowMs;

    if (this.isPlaying() && this.analyser && this.freqData) {
      this.analyser.getByteFrequencyData(this.freqData);
      const bins = this.freqData.length;

      let bassSum = 0;
      const bassEnd = Math.min(8, bins);
      for (let i = 0; i < bassEnd; i++) bassSum += this.freqData[i];
      const rawBass = bassEnd > 0 ? bassSum / (bassEnd * 255) : 0;

      let midSum = 0;
      const midStart = bassEnd;
      const midEnd = Math.min(36, bins);
      for (let i = midStart; i < midEnd; i++) midSum += this.freqData[i];
      const rawMid = midEnd > midStart ? midSum / ((midEnd - midStart) * 255) : 0;

      let trebleSum = 0;
      const trebleStart = midEnd;
      const trebleEnd = Math.min(96, bins);
      for (let i = trebleStart; i < trebleEnd; i++) trebleSum += this.freqData[i];
      const rawTreble = trebleEnd > trebleStart ? trebleSum / ((trebleEnd - trebleStart) * 255) : 0;

      // Boost musical dynamic range slightly so orchestral material drives visuals expressively
      const scaledBass = clamp(Math.pow(rawBass * 1.35, 1.05), 0, 1);
      const scaledMid = clamp(Math.pow(rawMid * 1.45, 1.05), 0, 1);
      const scaledTreble = clamp(Math.pow(rawTreble * 1.85, 1.05), 0, 1);
      const rawEnergy = clamp(scaledBass * 0.45 + scaledMid * 0.35 + scaledTreble * 0.2, 0, 1);

      const alphaFast = 1 - Math.exp(-14 * dtSec);
      const alphaSlow = 1 - Math.exp(-2.8 * dtSec);

      this.smoothBass += (scaledBass - this.smoothBass) * alphaFast;
      this.smoothMid += (scaledMid - this.smoothMid) * alphaFast;
      this.smoothTreble += (scaledTreble - this.smoothTreble) * alphaFast;
      this.smoothEnergy += (rawEnergy - this.smoothEnergy) * alphaFast;

      // Fast-decaying beat transient detector
      const beatSource = scaledBass * 0.72 + scaledMid * 0.28;
      if (beatSource > this.avgBass * 1.24 + 0.055) {
        const delta = beatSource - this.avgBass;
        this.beatImpulse = clamp(Math.max(this.beatImpulse, delta * 2.4), 0, 1);
      }
      this.avgBass += (beatSource - this.avgBass) * alphaSlow;
      this.beatImpulse *= Math.exp(-7.5 * dtSec);

      return {
        energy: this.smoothEnergy,
        bass: this.smoothBass,
        mid: this.smoothMid,
        treble: this.smoothTreble,
        beat: this.beatImpulse,
      };
    }

    // Gentle organic breathing baseline when muted or idle
    const t = nowMs * 0.001;
    const breath = 0.5 + 0.5 * Math.sin(t * 1.15);
    const shimmer = 0.5 + 0.5 * Math.sin(t * 2.3 + 1.1);
    const targetBass = 0.042 + breath * 0.032;
    const targetMid = 0.045 + (0.5 + 0.5 * Math.cos(t * 0.85)) * 0.028;
    const targetTreble = 0.04 + shimmer * 0.035;
    const targetEnergy = 0.045 + breath * 0.03;

    const alphaIdle = 1 - Math.exp(-4.5 * dtSec);
    this.smoothBass += (targetBass - this.smoothBass) * alphaIdle;
    this.smoothMid += (targetMid - this.smoothMid) * alphaIdle;
    this.smoothTreble += (targetTreble - this.smoothTreble) * alphaIdle;
    this.smoothEnergy += (targetEnergy - this.smoothEnergy) * alphaIdle;
    this.beatImpulse *= Math.exp(-9 * dtSec);

    return {
      energy: this.smoothEnergy,
      bass: this.smoothBass,
      mid: this.smoothMid,
      treble: this.smoothTreble,
      beat: this.beatImpulse,
    };
  }

  public playSparkChime(pitchVariance = 0): void {
    const ctx = this.readyForSfx();
    if (!ctx) return;

    const now = ctx.currentTime;
    const baseIdx = Math.floor(Math.random() * (PENTATONIC_MIDI.length - 3));
    const transpose = Math.round(clamp(pitchVariance, -1, 1) * 5);

    for (let i = 0; i < 3; i++) {
      const midi = PENTATONIC_MIDI[baseIdx + i] + transpose;
      const start = now + i * 0.038;
      const pan = clamp((Math.random() - 0.5) * 0.9 + (i - 1) * 0.2, -0.85, 0.85);
      this.triggerCelestaVoice(midi, start, 0.72, 0.24 - i * 0.035, 0.58, pan);
    }
  }

  public playModeTransition(toNebula: boolean): void {
    const ctx = this.readyForSfx();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const dur = 1.45;

    // 1. Lush filtered shimmer sweep
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 3.2;
    const startFreq = toNebula ? 320 : 2900;
    const endFreq = toNebula ? 3200 : 340;
    filter.frequency.setValueAtTime(startFreq, now);
    filter.frequency.exponentialRampToValueAtTime(endFreq, now + dur * 0.85);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + dur * 0.35);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    noise.connect(filter);
    filter.connect(gain);
    this.routeToMaster(gain, 0.45, 0.85, 0);

    noise.start(now);
    noise.stop(now + dur + 0.05);

    // 2. Shimmering celesta bell chord arpeggio
    const notes = toNebula ? [60, 67, 71, 74, 79, 84] : [84, 79, 76, 72, 67, 60];
    notes.forEach((midi, idx) => {
      const t = now + idx * 0.065;
      const pan = ((idx / (notes.length - 1)) - 0.5) * 1.1;
      this.triggerCelestaVoice(midi, t, 1.35, 0.21, 0.75, pan);
    });
  }

  public playThemeChime(): void {
    const ctx = this.readyForSfx();
    if (!ctx) return;

    const now = ctx.currentTime;
    // Velvety harmonic fifth + major ninth swell
    const freqs = [midiToFreq(60), midiToFreq(67), midiToFreq(74)];

    freqs.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1400, now);

      const env = ctx.createGain();
      const peak = i === 0 ? 0.14 : 0.11;
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(peak, now + 0.18 + i * 0.04);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 1.45);

      osc.connect(filter);
      filter.connect(env);
      this.routeToMaster(env, 0.55, 0.78, (i - 1) * 0.45);

      osc.start(now);
      osc.stop(now + 1.5);
    });
  }

  public playPhotoFlip(open: boolean): void {
    const ctx = this.readyForSfx();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;

    // Delicate airy glass whoosh
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 4.5;
    bp.frequency.setValueAtTime(open ? 900 : 2400, now);
    bp.frequency.exponentialRampToValueAtTime(open ? 2800 : 850, now + 0.24);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.0001, now);
    nGain.gain.linearRampToValueAtTime(0.09, now + 0.05);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

    noise.connect(bp);
    bp.connect(nGain);
    this.routeToMaster(nGain, 0.5, 0.65, 0);
    noise.start(now);
    noise.stop(now + 0.3);

    // Glass bell pair
    const pair = open ? [79, 86] : [84, 76];
    pair.forEach((midi, idx) => {
      this.triggerCelestaVoice(midi, now + idx * 0.055, 0.68, 0.22, 0.62, idx === 0 ? -0.22 : 0.22);
    });
  }

  public playCountdownTick(step: number): void {
    const ctx = this.readyForSfx();
    if (!ctx) return;

    const now = ctx.currentTime;
    const clampedStep = clamp(Math.round(step), 1, 3);

    // 1. Resonant cinematic sub-pulse
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    const startHz = clampedStep === 1 ? 102 : clampedStep === 2 ? 92 : 84;
    sub.frequency.setValueAtTime(startHz, now);
    sub.frequency.exponentialRampToValueAtTime(38, now + 0.42);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.0001, now);
    subGain.gain.linearRampToValueAtTime(0.42, now + 0.015);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.58);

    sub.connect(subGain);
    this.routeToMaster(subGain, 0.9, 0.35, 0);
    sub.start(now);
    sub.stop(now + 0.62);

    // 2. Ascending tension crystalline bell (3 -> G4, 2 -> A4, 1 -> D5 + shimmer G5)
    const bellMidi = clampedStep === 3 ? 67 : clampedStep === 2 ? 69 : 74;
    this.triggerCelestaVoice(bellMidi, now, 1.25, 0.38, 0.8, 0);
    this.triggerCelestaVoice(bellMidi + 12, now + 0.012, 1.1, 0.24, 0.85, 0.25);
    if (clampedStep === 1) {
      this.triggerCelestaVoice(79, now + 0.045, 1.4, 0.28, 0.9, -0.25);
    }
  }

  public playFireworkLaunch(): void {
    const ctx = this.readyForSfx();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const dur = 0.72;
    const pan = (Math.random() - 0.5) * 1.1;

    // Filtered rising noise whistle
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 6.0;
    bp.frequency.setValueAtTime(480 + Math.random() * 140, now);
    bp.frequency.exponentialRampToValueAtTime(2500 + Math.random() * 500, now + dur);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.0001, now);
    nGain.gain.linearRampToValueAtTime(0.11, now + 0.08);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    noise.connect(bp);
    bp.connect(nGain);
    this.routeToMaster(nGain, 0.6, 0.5, pan);
    noise.start(now);
    noise.stop(now + dur + 0.04);

    // Delicate pitch-glide whistle partial
    const whistle = ctx.createOscillator();
    whistle.type = 'sine';
    whistle.frequency.setValueAtTime(620 + Math.random() * 120, now);
    whistle.frequency.exponentialRampToValueAtTime(2100 + Math.random() * 450, now + dur * 0.92);

    const wGain = ctx.createGain();
    wGain.gain.setValueAtTime(0.0001, now);
    wGain.gain.linearRampToValueAtTime(0.032, now + 0.12);
    wGain.gain.exponentialRampToValueAtTime(0.0001, now + dur * 0.95);

    whistle.connect(wGain);
    this.routeToMaster(wGain, 0.55, 0.55, pan);
    whistle.start(now);
    whistle.stop(now + dur);
  }

  public playFireworkBurst(intensity = 1): void {
    const ctx = this.readyForSfx();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const power = clamp(intensity, 0.35, 1.5);
    const basePan = (Math.random() - 0.5) * 1.2;

    // 1. Deep cinema sub-bass boom (110Hz -> 28Hz pitch drop)
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(110, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.52);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.0001, now);
    subGain.gain.linearRampToValueAtTime(0.46 * power, now + 0.012);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.72);

    sub.connect(subGain);
    this.routeToMaster(subGain, 0.95, 0.42, basePan * 0.4);
    sub.start(now);
    sub.stop(now + 0.76);

    // 2. Stereo band-passed explosion roar
    const roar = ctx.createBufferSource();
    roar.buffer = this.noiseBuffer;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1150 * (0.85 + 0.25 * power), now);
    lp.frequency.exponentialRampToValueAtTime(160, now + 1.05);

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(75, now);

    const roarGain = ctx.createGain();
    roarGain.gain.setValueAtTime(0.0001, now);
    roarGain.gain.linearRampToValueAtTime(0.34 * power, now + 0.02);
    roarGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.15);

    roar.connect(lp);
    lp.connect(hp);
    hp.connect(roarGain);
    this.routeToMaster(roarGain, 0.72, 0.68, basePan);
    roar.start(now);
    roar.stop(now + 1.2);

    // 3. Delayed high-frequency sparkling crackle pops cascade
    const crackleCount = Math.round(8 + power * 7);
    for (let i = 0; i < crackleCount; i++) {
      const delay = 0.28 + Math.random() * 0.78;
      const t = now + delay;
      const cPan = clamp(basePan + (Math.random() - 0.5) * 1.1, -0.95, 0.95);

      const pop = ctx.createBufferSource();
      pop.buffer = this.noiseBuffer;

      const cFilter = ctx.createBiquadFilter();
      cFilter.type = 'bandpass';
      cFilter.frequency.setValueAtTime(3400 + Math.random() * 4400, t);
      cFilter.Q.value = 3.2;

      const cGain = ctx.createGain();
      const popPeak = (0.045 + Math.random() * 0.065) * power;
      cGain.gain.setValueAtTime(0.0001, t);
      cGain.gain.linearRampToValueAtTime(popPeak, t + 0.004);
      cGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.042 + Math.random() * 0.035);

      pop.connect(cFilter);
      cFilter.connect(cGain);
      this.routeToMaster(cGain, 0.65, 0.45, cPan);
      pop.start(t, Math.random() * 1.2, 0.09);
    }

    // Trigger beat impulse visually on bursts too
    this.beatImpulse = clamp(Math.max(this.beatImpulse, 0.65 * power), 0, 1);
  }

  public playIntroSwell(): void {
    const ctx = this.readyForSfx();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;

    // 1. 3-second orchestral shimmer noise riser
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 2.4;
    filter.frequency.setValueAtTime(220, now);
    filter.frequency.exponentialRampToValueAtTime(3600, now + 2.45);
    filter.frequency.exponentialRampToValueAtTime(1200, now + 3.2);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.0001, now);
    nGain.gain.linearRampToValueAtTime(0.18, now + 2.35);
    nGain.gain.exponentialRampToValueAtTime(0.0001, now + 3.25);

    noise.connect(filter);
    filter.connect(nGain);
    this.routeToMaster(nGain, 0.4, 0.9, 0);
    noise.start(now);
    noise.stop(now + 3.3);

    // 2. Warm strings crescendo chord (Cmaj9)
    this.triggerStringsChord([48, 55, 60, 64, 67, 71, 74], now, 3.1, 0.48);

    // 3. Golden major-9th celesta bell bloom sweeping upward
    const bloomNotes = [60, 64, 67, 71, 74, 79, 83, 86, 88];
    bloomNotes.forEach((midi, idx) => {
      const t = now + 1.15 + idx * 0.145;
      const pan = ((idx / (bloomNotes.length - 1)) - 0.5) * 1.2;
      this.triggerCelestaVoice(midi, t, 2.0, 0.24 + idx * 0.012, 0.88, pan);
    });
  }

  public dispose(): void {
    this.disposed = true;
    this.enabled = false;
    this.stopSequencer();

    try {
      this.dryBus?.disconnect();
      this.reverbSend?.disconnect();
      this.convolver?.disconnect();
      this.wetGain?.disconnect();
      this.compressor?.disconnect();
      this.masterGain?.disconnect();
      this.analyser?.disconnect();
    } catch {
      // Ignore disconnect errors during teardown
    }

    if (this.ctx) {
      this.ctx.close().catch(() => {
        // Ignore close errors
      });
    }

    this.ctx = null;
    this.dryBus = null;
    this.reverbSend = null;
    this.convolver = null;
    this.wetGain = null;
    this.compressor = null;
    this.masterGain = null;
    this.analyser = null;
    this.noiseBuffer = null;
    this.freqData = null;
  }

  private ensureGraph(): void {
    if (this.ctx || typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext ?? (window as WebkitAudioWindow).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const dryBus = ctx.createGain();
    dryBus.gain.value = 0.86;

    const reverbSend = ctx.createGain();
    reverbSend.gain.value = 0.65;

    const convolver = ctx.createConvolver();
    convolver.buffer = this.createConcertHallIR(ctx, 2.8);

    const wetGain = ctx.createGain();
    wetGain.gain.value = 0.58;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 18;
    compressor.ratio.value = 4.2;
    compressor.attack.value = 0.006;
    compressor.release.value = 0.22;

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0.0001;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.78;

    dryBus.connect(compressor);
    reverbSend.connect(convolver);
    convolver.connect(wetGain);
    wetGain.connect(compressor);

    compressor.connect(masterGain);
    masterGain.connect(analyser);
    analyser.connect(ctx.destination);

    this.dryBus = dryBus;
    this.reverbSend = reverbSend;
    this.convolver = convolver;
    this.wetGain = wetGain;
    this.compressor = compressor;
    this.masterGain = masterGain;
    this.analyser = analyser;
    this.noiseBuffer = this.createNoiseBuffer(ctx, 2.2);
    this.freqData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
  }

  private readyForSfx(): AudioContext | null {
    if (!this.enabled || this.disposed) return null;
    this.ensureGraph();
    if (!this.ctx) return null;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {
        // Ignore resume failure if outside user gesture
      });
    }
    return this.ctx;
  }

  private createConcertHallIR(ctx: AudioContext, durationSec: number): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(sampleRate * durationSec);
    const ir = ctx.createBuffer(2, length, sampleRate);

    // Deterministic seeded PRNG for lush, consistent stereo decorrelation
    let seed = 0x51a7c0de;
    const nextRand = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed / 0xffffffff) * 2 - 1;
    };

    const earlyReflections = [
      { ms: 14, gainL: 0.42, gainR: 0.26 },
      { ms: 23, gainL: 0.25, gainR: 0.39 },
      { ms: 37, gainL: 0.31, gainR: 0.22 },
      { ms: 52, gainL: 0.19, gainR: 0.28 },
      { ms: 68, gainL: 0.21, gainR: 0.18 },
    ];

    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      let lpState = 0;

      for (let i = 0; i < length; i++) {
        const t = i / length;
        // Soft pre-delay swell + lush exponential concert-hall decay
        const attack = Math.min(1, i / (sampleRate * 0.022));
        const decay = Math.pow(1 - t, 2.65) * Math.exp(-t * 2.1);
        const white = nextRand();

        // Warm high-frequency absorption that increases over the reverb tail
        const cutoff = 0.24 * (1 - t * 0.65) + 0.04;
        lpState += (white - lpState) * cutoff;
        data[i] = lpState * decay * attack * 0.62;
      }

      // Inject discrete early concert-hall reflections
      for (const tap of earlyReflections) {
        const idx = Math.floor((tap.ms * 0.001) * sampleRate);
        if (idx < length) {
          data[idx] += (ch === 0 ? tap.gainL : tap.gainR) * 0.45;
        }
      }
    }

    return ir;
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private routeToMaster(
    source: AudioNode,
    dryLevel: number,
    reverbLevel: number,
    pan: number
  ): void {
    if (!this.ctx || !this.dryBus || !this.reverbSend) return;

    let outNode: AudioNode = source;
    if (typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = clamp(pan, -1, 1);
      source.connect(panner);
      outNode = panner;
    }

    if (dryLevel > 0.001) {
      const d = this.ctx.createGain();
      d.gain.value = dryLevel;
      outNode.connect(d);
      d.connect(this.dryBus);
    }

    if (reverbLevel > 0.001) {
      const w = this.ctx.createGain();
      w.gain.value = reverbLevel;
      outNode.connect(w);
      w.connect(this.reverbSend);
    }
  }

  private startSequencer(): void {
    if (!this.ctx) return;
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }

    this.playing = true;
    this.loopOriginTime = this.ctx.currentTime + 0.08;
    this.lastScheduledBeat = -0.001;

    this.schedulerTimer = window.setInterval(() => {
      this.scheduleTick();
    }, SCHEDULER_INTERVAL_MS);
  }

  private stopSequencer(): void {
    this.playing = false;
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  private scheduleTick(): void {
    if (!this.enabled || !this.playing || !this.ctx || this.ctx.state !== 'running') {
      return;
    }

    const track = TRACKS[this.trackIndex] ?? TRACKS[0];
    const secPerBeat = 60 / track.bpm;
    const horizonTime = this.ctx.currentTime + SCHEDULE_AHEAD_SEC;

    // Guard against tab-background jumps by resyncing loopOriginTime cleanly
    if (horizonTime - this.loopOriginTime > track.totalBeats * secPerBeat * 1.5) {
      this.loopOriginTime = this.ctx.currentTime + 0.05;
      this.lastScheduledBeat = -0.001;
    }

    let safety = 0;
    while (safety++ < 4) {
      const targetBeat = (horizonTime - this.loopOriginTime) / secPerBeat;
      if (targetBeat <= this.lastScheduledBeat) break;

      const windowStart = this.lastScheduledBeat;
      const windowEnd = Math.min(targetBeat, track.totalBeats - 0.0001);

      if (windowEnd > windowStart) {
        this.scheduleTrackWindow(track, windowStart, windowEnd, secPerBeat);
        this.lastScheduledBeat = windowEnd;
      }

      if (targetBeat >= track.totalBeats - 0.0001) {
        this.loopOriginTime += track.totalBeats * secPerBeat;
        this.lastScheduledBeat = -0.001;
      } else {
        break;
      }
    }
  }

  private scheduleTrackWindow(
    track: MusicTrack,
    fromBeat: number,
    toBeat: number,
    secPerBeat: number
  ): void {
    // Melody — Starlight Celesta / Music-Box
    for (const ev of track.melody) {
      if (ev.beat > fromBeat && ev.beat <= toBeat) {
        const startTime = this.loopOriginTime + ev.beat * secPerBeat;
        const durSec = Math.max(0.18, ev.dur * secPerBeat);
        const vel = (ev.vel ?? 0.85) * 0.29;
        const pan = clamp((ev.midi - 72) * 0.032, -0.5, 0.5);
        this.triggerCelestaVoice(ev.midi, startTime, durSec, vel, 0.62, pan);
      }
    }

    // Harmony — Ethereal high celesta counter-melody
    for (const ev of track.harmony) {
      if (ev.beat > fromBeat && ev.beat <= toBeat) {
        const startTime = this.loopOriginTime + ev.beat * secPerBeat;
        const durSec = Math.max(0.3, ev.dur * secPerBeat);
        const vel = (ev.vel ?? 0.45) * 0.24;
        const pan = clamp((76 - ev.midi) * 0.038, -0.65, 0.65);
        this.triggerCelestaVoice(ev.midi, startTime, durSec, vel, 0.84, pan);
      }
    }

    // Chords — Cinema Warm Strings Pad
    for (const ch of track.chords) {
      if (ch.beat > fromBeat && ch.beat <= toBeat) {
        const startTime = this.loopOriginTime + ch.beat * secPerBeat;
        const durSec = Math.max(0.5, ch.dur * secPerBeat);
        this.triggerStringsChord(ch.notes, startTime, durSec, (ch.vel ?? 0.45) * 0.36);
      }
    }

    // Bass — Deep Warm Sub-Bass
    for (const ev of track.bass) {
      if (ev.beat > fromBeat && ev.beat <= toBeat) {
        const startTime = this.loopOriginTime + ev.beat * secPerBeat;
        const durSec = Math.max(0.4, ev.dur * secPerBeat);
        this.triggerSubBass(ev.midi, startTime, durSec, (ev.vel ?? 0.65) * 0.34);
      }
    }

    // Sparkling Sleigh Bells on half-beat subdivisions
    if (track.sleighBells) {
      const step = 0.5;
      const firstIdx = Math.max(0, Math.floor(fromBeat / step) + 1);
      const lastIdx = Math.floor(toBeat / step);
      for (let idx = firstIdx; idx <= lastIdx; idx++) {
        const beat = idx * step;
        if (beat > fromBeat && beat <= toBeat && beat < track.totalBeats) {
          const startTime = this.loopOriginTime + beat * secPerBeat;
          const isDownbeat = idx % 2 === 0;
          const accent = isDownbeat ? 0.85 : 0.46;
          const pan = idx % 4 < 2 ? -0.38 : 0.38;
          this.triggerSleighBell(startTime, accent, pan);
        }
      }
    }
  }

  private triggerCelestaVoice(
    midi: number,
    startTime: number,
    durSec: number,
    velocity: number,
    reverbAmt: number,
    pan: number
  ): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const f0 = midiToFreq(midi);
    const release = Math.max(0.55, durSec * 1.15);

    const voiceGain = ctx.createGain();
    voiceGain.gain.setValueAtTime(0.0001, startTime);
    voiceGain.gain.linearRampToValueAtTime(velocity, startTime + 0.007);
    voiceGain.gain.exponentialRampToValueAtTime(Math.max(0.0001, velocity * 0.22), startTime + release * 0.45);
    voiceGain.gain.exponentialRampToValueAtTime(0.0001, startTime + release);

    // Fundamental sine
    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(f0, startTime);
    osc1.connect(voiceGain);

    // 2nd bell harmonic
    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(f0 * 2.0, startTime);
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.32, startTime);
    g2.gain.exponentialRampToValueAtTime(0.001, startTime + release * 0.55);
    osc2.connect(g2);
    g2.connect(voiceGain);

    // 3rd bell harmonic
    const osc3 = ctx.createOscillator();
    osc3.type = 'sine';
    osc3.frequency.setValueAtTime(f0 * 3.004, startTime);
    const g3 = ctx.createGain();
    g3.gain.setValueAtTime(0.14, startTime);
    g3.gain.exponentialRampToValueAtTime(0.001, startTime + release * 0.32);
    osc3.connect(g3);
    g3.connect(voiceGain);

    // High metallic shimmer transient
    const shimmer = ctx.createOscillator();
    shimmer.type = 'sine';
    shimmer.frequency.setValueAtTime(Math.min(13500, f0 * 5.42), startTime);
    const gShim = ctx.createGain();
    gShim.gain.setValueAtTime(0.11, startTime);
    gShim.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.055);
    shimmer.connect(gShim);
    gShim.connect(voiceGain);

    this.routeToMaster(voiceGain, 0.72, reverbAmt, pan);

    const stopAt = startTime + release + 0.05;
    osc1.start(startTime);
    osc2.start(startTime);
    osc3.start(startTime);
    shimmer.start(startTime);

    osc1.stop(stopAt);
    osc2.stop(stopAt);
    osc3.stop(stopAt);
    shimmer.stop(startTime + 0.07);
  }

  private triggerStringsChord(
    notes: number[],
    startTime: number,
    durSec: number,
    velocity: number
  ): void {
    if (!this.ctx || notes.length === 0) return;
    const ctx = this.ctx;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 0.85;
    filter.frequency.setValueAtTime(620, startTime);
    filter.frequency.linearRampToValueAtTime(920, startTime + durSec * 0.48);
    filter.frequency.linearRampToValueAtTime(680, startTime + durSec + 0.45);

    // Gentle LFO sweep on the warm low-pass cutoff
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(0.42, startTime);
    const lfoGain = ctx.createGain();
    lfoGain.gain.setValueAtTime(95, startTime);
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);

    const env = ctx.createGain();
    const attack = clamp(durSec * 0.34, 0.28, 0.95);
    const release = 0.75;
    const perVoiceVel = velocity / Math.sqrt(notes.length);

    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(perVoiceVel, startTime + attack);
    env.gain.setValueAtTime(perVoiceVel * 0.92, startTime + Math.max(attack, durSec - 0.12));
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + durSec + release);

    filter.connect(env);
    this.routeToMaster(env, 0.44, 0.88, 0);

    const stopAt = startTime + durSec + release + 0.08;
    lfo.start(startTime);
    lfo.stop(stopAt);

    notes.forEach((midi, idx) => {
      const freq = midiToFreq(midi);
      const voicePan = notes.length > 1 ? ((idx / (notes.length - 1)) - 0.5) * 0.85 : 0;

      // Detuned sawtooth + triangle pair
      const saw = ctx.createOscillator();
      saw.type = 'sawtooth';
      saw.frequency.setValueAtTime(freq, startTime);
      saw.detune.setValueAtTime(-6.5, startTime);

      const tri = ctx.createOscillator();
      tri.type = 'triangle';
      tri.frequency.setValueAtTime(freq, startTime);
      tri.detune.setValueAtTime(6.5, startTime);

      const vGain = ctx.createGain();
      vGain.gain.value = 0.55;

      saw.connect(vGain);
      tri.connect(vGain);

      if (typeof ctx.createStereoPanner === 'function') {
        const panner = ctx.createStereoPanner();
        panner.pan.value = voicePan;
        vGain.connect(panner);
        panner.connect(filter);
      } else {
        vGain.connect(filter);
      }

      saw.start(startTime);
      tri.start(startTime);
      saw.stop(stopAt);
      tri.stop(stopAt);
    });
  }

  private triggerSubBass(
    midi: number,
    startTime: number,
    durSec: number,
    velocity: number
  ): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const f0 = midiToFreq(midi);

    const env = ctx.createGain();
    const release = 0.45;
    env.gain.setValueAtTime(0.0001, startTime);
    env.gain.linearRampToValueAtTime(velocity, startTime + 0.08);
    env.gain.setValueAtTime(velocity * 0.86, startTime + Math.max(0.12, durSec - 0.15));
    env.gain.exponentialRampToValueAtTime(0.0001, startTime + durSec + release);

    const sine = ctx.createOscillator();
    sine.type = 'sine';
    sine.frequency.setValueAtTime(f0, startTime);
    sine.connect(env);

    // Subtle low-passed triangle octave for warm body on small speakers
    const tri = ctx.createOscillator();
    tri.type = 'triangle';
    tri.frequency.setValueAtTime(f0 * 2, startTime);
    const triLp = ctx.createBiquadFilter();
    triLp.type = 'lowpass';
    triLp.frequency.setValueAtTime(260, startTime);
    const triGain = ctx.createGain();
    triGain.gain.value = 0.24;

    tri.connect(triLp);
    triLp.connect(triGain);
    triGain.connect(env);

    this.routeToMaster(env, 0.9, 0.22, 0);

    const stopAt = startTime + durSec + release + 0.05;
    sine.start(startTime);
    tri.start(startTime);
    sine.stop(stopAt);
    tri.stop(stopAt);
  }

  private triggerSleighBell(startTime: number, accent: number, pan: number): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const ctx = this.ctx;

    // Band-passed & high-passed metallic burst
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(5200, startTime);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(7200 + Math.random() * 900, startTime);
    bp.Q.value = 2.8;

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.0001, startTime);
    nGain.gain.linearRampToValueAtTime(0.062 * accent, startTime + 0.005);
    nGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.085);

    noise.connect(hp);
    hp.connect(bp);
    bp.connect(nGain);
    this.routeToMaster(nGain, 0.65, 0.5, pan);
    noise.start(startTime, Math.random() * 1.4, 0.11);

    // High inharmonic jingle chime pair
    const chimeFreqs = [4180 + Math.random() * 220, 5690 + Math.random() * 340];
    for (const freq of chimeFreqs) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, startTime);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, startTime);
      g.gain.linearRampToValueAtTime(0.018 * accent, startTime + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.068);

      osc.connect(g);
      this.routeToMaster(g, 0.6, 0.55, pan);
      osc.start(startTime);
      osc.stop(startTime + 0.075);
    }
  }
}
