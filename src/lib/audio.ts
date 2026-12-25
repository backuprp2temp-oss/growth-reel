import { TimelinePlan } from '../types';

/**
 * Procedural Web Audio synthesizer that produces crisp, subtle UI/motion SFX
 * and an atmospheric emerald synth pad locked to the video timeline.
 * Connects to both speakers (for preview) and a MediaStreamDestination (for video export!).
 */
export class GrowthAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private streamDest: MediaStreamAudioDestinationNode | null = null;
  private ambientStopper: (() => void) | null = null;
  private triggeredKeys = new Set<string>();
  private enabled = true;

  public ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.enabled ? 0.55 : 0;
      this.masterGain.connect(this.ctx.destination);
      this.streamDest = this.ctx.createMediaStreamDestination();
      this.masterGain.connect(this.streamDest);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(enabled ? 0.55 : 0, this.ctx.currentTime, 0.04);
    }
  }

  public getAudioStream(): MediaStream | null {
    this.ensureContext();
    return this.streamDest ? this.streamDest.stream : null;
  }

  public resetTriggers(): void {
    this.triggeredKeys.clear();
  }

  public startAmbientBed(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.enabled) return;
    this.stopAmbientBed();

    const now = ctx.currentTime;
    const padGain = ctx.createGain();
    padGain.gain.setValueAtTime(0.001, now);
    padGain.gain.exponentialRampToValueAtTime(0.075, now + 0.8);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, now);

    const freqs = [110, 164.81, 220, 261.63]; // warm Am7 ambient chord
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
    padGain.connect(this.masterGain);

    this.ambientStopper = () => {
      try {
        const stopAt = ctx.currentTime;
        padGain.gain.cancelScheduledValues(stopAt);
        padGain.gain.setValueAtTime(Math.max(0.001, padGain.gain.value), stopAt);
        padGain.gain.exponentialRampToValueAtTime(0.0001, stopAt + 0.25);
        setTimeout(() => {
          oscs.forEach((o) => {
            try { o.stop(); } catch {}
          });
          padGain.disconnect();
        }, 300);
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
    if (!this.enabled || curTime < prevTime) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const crossed = (key: string, eventTime: number, fn: () => void) => {
      if (!this.triggeredKeys.has(key) && prevTime <= eventTime && curTime >= eventTime) {
        this.triggeredKeys.add(key);
        fn();
      }
    };

    if (plan.rewindEnd > plan.hookEnd) {
      crossed('rewind', plan.hookEnd + 0.04, () => this.playWhoosh(0.45, 580, 140));
    }

    for (const seg of plan.segments) {
      crossed(`pop-${seg.milestoneId}`, seg.holdStart, () => {
        this.playPop(520 + seg.milestoneIndex * 45);
      });
      crossed(`close-${seg.milestoneId}`, seg.holdEnd, () => {
        this.playSoftTick(320);
      });
    }

    crossed('zoomout', plan.drawEnd, () => this.playWhoosh(0.75, 220, 720));
    crossed('collage', plan.collageStart, () => this.playChordHit());
    crossed('finale', plan.totalStatStart, () => this.playFinalChime());
  }

  private playPop(freq: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 0.72, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.45, now + 0.08);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.22, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  private playSoftTick(freq: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.55, now + 0.09);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.09, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  private playWhoosh(duration: number, startFreq: number, endFreq: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const bufferSize = Math.floor(this.ctx.sampleRate * duration);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.6;
    filter.frequency.setValueAtTime(startFreq, now);
    filter.frequency.exponentialRampToValueAtTime(endFreq, now + duration);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + duration * 0.3);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + duration);
  }

  private playChordHit(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const freqs = [220, 329.63, 440, 523.25];
    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + idx * 0.035);
      gain.gain.setValueAtTime(0.001, now + idx * 0.035);
      gain.gain.exponentialRampToValueAtTime(0.09, now + idx * 0.035 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.035 + 1.1);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + idx * 0.035);
      osc.stop(now + idx * 0.035 + 1.15);
    });
  }

  private playFinalChime(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const freqs = [523.25, 659.25, 783.99, 1046.5];
    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + idx * 0.055);
      gain.gain.setValueAtTime(0.001, now + idx * 0.055);
      gain.gain.exponentialRampToValueAtTime(0.11, now + idx * 0.055 + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.055 + 1.35);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now + idx * 0.055);
      osc.stop(now + idx * 0.055 + 1.4);
    });
  }

  public dispose(): void {
    this.stopAmbientBed();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
