import { AudioPreset, TimelinePlan } from '../types';
import { clamp } from './format';

/**
 * Shared sound scheduling primitives used by both live Web Audio preview
 * and deterministic OfflineAudioContext WAV export.
 */
function schedulePop(ctx: BaseAudioContext, dest: AudioNode, at: number, freq: number): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq * 0.72, at);
  osc.frequency.exponentialRampToValueAtTime(freq * 1.45, at + 0.08);

  gain.gain.setValueAtTime(0.001, at);
  gain.gain.exponentialRampToValueAtTime(0.22, at + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.28);

  osc.connect(gain);
  gain.connect(dest);
  osc.start(at);
  osc.stop(at + 0.32);
}

function scheduleSoftTick(ctx: BaseAudioContext, dest: AudioNode, at: number, freq: number): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(freq, at);
  osc.frequency.exponentialRampToValueAtTime(freq * 0.55, at + 0.085);

  gain.gain.setValueAtTime(0.001, at);
  gain.gain.exponentialRampToValueAtTime(0.09, at + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.11);

  osc.connect(gain);
  gain.connect(dest);
  osc.start(at);
  osc.stop(at + 0.13);
}

function scheduleWhoosh(
  ctx: BaseAudioContext,
  dest: AudioNode,
  at: number,
  duration: number,
  startFreq: number,
  endFreq: number
): void {
  const bufferSize = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  // Seeded deterministic noise so offline & live sound identical
  let seed = 1337;
  for (let i = 0; i < bufferSize; i++) {
    seed = (seed * 16807) % 2147483647;
    data[i] = (seed / 2147483647) * 2 - 1;
  }

  const noise = ctx.createBufferSource();
  noise.buffer = buffer;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = 1.6;
  filter.frequency.setValueAtTime(startFreq, at);
  filter.frequency.exponentialRampToValueAtTime(endFreq, at + duration);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.001, at);
  gain.gain.linearRampToValueAtTime(0.14, at + duration * 0.3);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);

  noise.connect(filter);
  filter.connect(gain);
  gain.connect(dest);
  noise.start(at);
  noise.stop(at + duration + 0.02);
}

function scheduleChordHit(ctx: BaseAudioContext, dest: AudioNode, at: number): void {
  const freqs = [220, 329.63, 440, 523.25];
  freqs.forEach((f, idx) => {
    const t = at + idx * 0.035;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(f, t);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.exponentialRampToValueAtTime(0.085, t + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.05);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(t);
    osc.stop(t + 1.15);
  });
}

function scheduleFinalChime(ctx: BaseAudioContext, dest: AudioNode, at: number): void {
  const freqs = [523.25, 659.25, 783.99, 1046.5];
  freqs.forEach((f, idx) => {
    const t = at + idx * 0.055;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f, t);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.exponentialRampToValueAtTime(0.10, t + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.25);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(t);
    osc.stop(t + 1.35);
  });
}

function encodeAudioBufferToWav(buffer: AudioBuffer): ArrayBuffer {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const numSamples = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numSamples * blockAlign;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  const channels = Array.from({ length: numChannels }, (_, i) => buffer.getChannelData(i));
  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = clamp(channels[ch][i], -1, 1);
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return arrayBuffer;
}

/**
 * Deterministically renders the entire video soundtrack into a PCM WAV buffer
 * via OfflineAudioContext (sample-accurate sync with zero live dropouts!).
 */
export async function renderOfflineAudioWav(
  plan: TimelinePlan,
  preset: AudioPreset,
  volume: number
): Promise<ArrayBuffer | null> {
  if (typeof OfflineAudioContext === 'undefined' || preset === 'silent' || volume <= 0.001) {
    return null;
  }

  const sampleRate = 48_000;
  const duration = Math.max(1, plan.duration);
  const offline = new OfflineAudioContext(2, Math.ceil(duration * sampleRate), sampleRate);

  const compressor = offline.createDynamicsCompressor();
  compressor.threshold.value = -14;
  compressor.knee.value = 18;
  compressor.ratio.value = 4;
  compressor.attack.value = 0.01;
  compressor.release.value = 0.2;

  const master = offline.createGain();
  master.gain.setValueAtTime(clamp(volume, 0, 1) * 0.65, 0);
  // Smooth final fade-out over the last 0.25s so WAV never pops on video end
  master.gain.setValueAtTime(clamp(volume, 0, 1) * 0.65, Math.max(0, duration - 0.25));
  master.gain.linearRampToValueAtTime(0.0001, duration);

  compressor.connect(master);
  master.connect(offline.destination);

  // Ambient pad bed for 'synth' preset
  if (preset === 'synth') {
    const padGain = offline.createGain();
    padGain.gain.setValueAtTime(0.001, 0);
    padGain.gain.exponentialRampToValueAtTime(0.07, 0.8);
    padGain.gain.setValueAtTime(0.07, Math.max(0.9, duration - 0.6));
    padGain.gain.exponentialRampToValueAtTime(0.0001, duration);

    const filter = offline.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(430, 0);

    [110, 164.81, 220, 261.63].forEach((f, idx) => {
      const osc = offline.createOscillator();
      osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(f, 0);
      osc.detune.setValueAtTime((idx - 1.5) * 4, 0);
      osc.connect(filter);
      osc.start(0);
      osc.stop(duration);
    });
    filter.connect(padGain);
    padGain.connect(compressor);
  }

  // Timeline SFX cues
  if (plan.rewindEnd > plan.hookEnd && preset === 'synth') {
    scheduleWhoosh(offline, compressor, plan.hookEnd + 0.04, 0.44, 580, 140);
  }
  for (const seg of plan.segments) {
    schedulePop(offline, compressor, seg.holdStart, 520 + seg.milestoneIndex * 42);
    if (preset === 'synth') {
      scheduleSoftTick(offline, compressor, seg.holdEnd, 320);
    }
  }
  if (preset === 'synth') {
    scheduleWhoosh(offline, compressor, plan.drawEnd, 0.72, 220, 720);
    scheduleChordHit(offline, compressor, plan.collageStart);
  }
  scheduleFinalChime(offline, compressor, Math.min(plan.totalStatStart, Math.max(0, duration - 0.8)));

  const rendered = await offline.startRendering();
  return encodeAudioBufferToWav(rendered);
}

/**
 * Live Web Audio preview engine with DynamicsCompressorNode and preset support.
 */
export class GrowthAudioEngine {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private streamDest: MediaStreamAudioDestinationNode | null = null;
  private ambientStopper: (() => void) | null = null;
  private triggeredKeys = new Set<string>();
  private enabled = true;
  private preset: AudioPreset = 'synth';
  private volume = 0.75;

  public ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 4;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.getEffectiveGain();
      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
      this.streamDest = this.ctx.createMediaStreamDestination();
      this.masterGain.connect(this.streamDest);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public isSuspended(): boolean {
    return !this.ctx || this.ctx.state === 'suspended';
  }

  private getEffectiveGain(): number {
    if (!this.enabled || this.preset === 'silent') return 0;
    return clamp(this.volume, 0, 1) * 0.65;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.syncGain();
  }

  public setPreset(preset: AudioPreset): void {
    this.preset = preset;
    this.syncGain();
    if (preset !== 'synth') this.stopAmbientBed();
  }

  public setVolume(volume: number): void {
    this.volume = clamp(volume, 0, 1);
    this.syncGain();
  }

  private syncGain(): void {
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.getEffectiveGain(), this.ctx.currentTime, 0.03);
    }
  }

  public getAudioStream(): MediaStream | null {
    this.ensureContext();
    return this.streamDest ? this.streamDest.stream : null;
  }

  public resetTriggers(): void {
    this.triggeredKeys.clear();
  }

  /** Mark events before `timeSec` as already triggered so forward scrubbing stays quiet. */
  public markTriggersBefore(timeSec: number, plan: TimelinePlan): void {
    this.triggeredKeys.clear();
    if (plan.hookEnd + 0.04 < timeSec) this.triggeredKeys.add('rewind');
    for (const seg of plan.segments) {
      if (seg.holdStart < timeSec) this.triggeredKeys.add(`pop-${seg.milestoneId}`);
      if (seg.holdEnd < timeSec) this.triggeredKeys.add(`close-${seg.milestoneId}`);
    }
    if (plan.drawEnd < timeSec) this.triggeredKeys.add('zoomout');
    if (plan.collageStart < timeSec) this.triggeredKeys.add('collage');
    if (plan.totalStatStart < timeSec) this.triggeredKeys.add('finale');
  }

  public startAmbientBed(): void {
    if (this.preset !== 'synth' || !this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.compressor) return;
    this.stopAmbientBed();

    const now = ctx.currentTime;
    const padGain = ctx.createGain();
    padGain.gain.setValueAtTime(0.001, now);
    padGain.gain.exponentialRampToValueAtTime(0.07, now + 0.8);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(430, now);

    const freqs = [110, 164.81, 220, 261.63];
    const oscs = freqs.map((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(f, now);
      osc.detune.setValueAtTime((idx - 1.5) * 4, now);
      osc.connect(filter);
      osc.start(now);
      return osc;
    });

    filter.connect(padGain);
    padGain.connect(this.compressor);

    this.ambientStopper = () => {
      try {
        if (!this.ctx || this.ctx.state === 'closed') return;
        const stopAt = this.ctx.currentTime;
        padGain.gain.cancelScheduledValues(stopAt);
        padGain.gain.setValueAtTime(Math.max(0.001, padGain.gain.value), stopAt);
        padGain.gain.exponentialRampToValueAtTime(0.0001, stopAt + 0.22);
        setTimeout(() => {
          oscs.forEach((o) => {
            try { o.stop(); } catch {}
          });
          try { padGain.disconnect(); } catch {}
        }, 260);
      } catch {}
    };
  }

  public stopAmbientBed(): void {
    if (this.ambientStopper) {
      this.ambientStopper();
      this.ambientStopper = null;
    }
  }

  public triggerTimelineEvents(prevTime: number, curTime: number, plan: TimelinePlan): void {
    if (!this.enabled || this.preset === 'silent' || curTime < prevTime) return;
    // Ignore large jumps (> 0.6s) caused by scrubbing so skipped SFX never burst together
    if (curTime - prevTime > 0.6) {
      this.markTriggersBefore(curTime, plan);
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.compressor) return;

    const now = ctx.currentTime;
    const dest = this.compressor;
    const crossed = (key: string, eventTime: number, fn: () => void) => {
      if (!this.triggeredKeys.has(key) && prevTime <= eventTime && curTime >= eventTime) {
        this.triggeredKeys.add(key);
        fn();
      }
    };

    if (plan.rewindEnd > plan.hookEnd && this.preset === 'synth') {
      crossed('rewind', plan.hookEnd + 0.04, () => scheduleWhoosh(ctx, dest, now, 0.44, 580, 140));
    }

    for (const seg of plan.segments) {
      crossed(`pop-${seg.milestoneId}`, seg.holdStart, () =>
        schedulePop(ctx, dest, now, 520 + seg.milestoneIndex * 42)
      );
      if (this.preset === 'synth') {
        crossed(`close-${seg.milestoneId}`, seg.holdEnd, () => scheduleSoftTick(ctx, dest, now, 320));
      }
    }

    if (this.preset === 'synth') {
      crossed('zoomout', plan.drawEnd, () => scheduleWhoosh(ctx, dest, now, 0.72, 220, 720));
      crossed('collage', plan.collageStart, () => scheduleChordHit(ctx, dest, now));
    }
    crossed('finale', plan.totalStatStart, () => scheduleFinalChime(ctx, dest, now));
  }

  public dispose(): void {
    this.stopAmbientBed();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
      this.compressor = null;
      this.masterGain = null;
      this.streamDest = null;
    }
  }
}
