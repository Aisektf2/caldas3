export class GameAudio {
  private ctx: AudioContext | null = null;
  private muted = false;
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private skidGain: GainNode | null = null;
  private skidSource: AudioBufferSourceNode | null = null;
  private skidNoiseBuf: AudioBuffer | null = null;
  private sirenPhase = 0;

  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }
    this.ensureNoiseBuffers();
  }

  isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.muted) {
      this.silenceLoops();
    }
    return this.muted;
  }

  silenceLoops(): void {
    if (this.engineGain && this.ctx) {
      this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    }
    if (this.sirenGain && this.ctx) {
      this.sirenGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    }
    if (this.skidGain && this.ctx) {
      this.skidGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    }
  }

  private ensureLoops(): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (!this.engineOsc || !this.engineGain) {
      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 55;

      this.engineSubOsc = this.ctx.createOscillator();
      this.engineSubOsc.type = 'triangle';
      this.engineSubOsc.frequency.value = 27.5;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 280;

      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;

      this.engineOsc.connect(filter);
      this.engineSubOsc.connect(filter);
      filter.connect(this.engineGain);
      this.engineGain.connect(this.ctx.destination);
      this.engineOsc.start();
      this.engineSubOsc.start();
    }
    if (!this.sirenOsc || !this.sirenGain) {
      this.sirenOsc = this.ctx.createOscillator();
      this.sirenOsc.type = 'triangle';
      this.sirenOsc.frequency.value = 660;
      this.sirenGain = this.ctx.createGain();
      this.sirenGain.gain.value = 0;
      this.sirenOsc.connect(this.sirenGain);
      this.sirenGain.connect(this.ctx.destination);
      this.sirenOsc.start();
    }
    if (!this.skidGain && this.skidNoiseBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.skidNoiseBuf;
      src.loop = true;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1150;
      bp.Q.value = 4.2;

      this.skidGain = this.ctx.createGain();
      this.skidGain.gain.value = 0;
      src.connect(bp);
      bp.connect(this.skidGain);
      this.skidGain.connect(this.ctx.destination);
      src.start();
      this.skidSource = src;
    }
  }

  updateDrivingLoops(
    inVehicle: boolean,
    speed: number,
    anySiren: boolean,
    dt: number,
    rpmNorm = 0.2,
    skidIntensity = 0
  ): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') {
      this.silenceLoops();
      return;
    }
    this.ensureLoops();

    const now = this.ctx.currentTime;
    if (this.engineOsc && this.engineGain) {
      if (inVehicle) {
        const clampedRpm = Math.max(0.15, Math.min(1, rpmNorm));
        const freq = 44 + clampedRpm * 92 + Math.min(35, Math.abs(speed) * 0.9);
        this.engineOsc.frequency.setTargetAtTime(freq, now, 0.05);
        this.engineSubOsc?.frequency.setTargetAtTime(freq * 0.5, now, 0.05);
        this.engineGain.gain.setTargetAtTime(0.028 + clampedRpm * 0.036, now, 0.06);
      } else {
        this.engineGain.gain.setTargetAtTime(0, now, 0.06);
      }
    }

    if (this.skidGain && this.skidSource) {
      const targetSkid = inVehicle && skidIntensity > 0.05 ? Math.min(0.045, skidIntensity * 0.042) : 0;
      this.skidGain.gain.setTargetAtTime(targetSkid, now, 0.04);
    }

    if (this.sirenOsc && this.sirenGain) {
      if (anySiren) {
        this.sirenPhase += dt * 4.8;
        const wail = 690 + Math.sin(this.sirenPhase) * 210;
        this.sirenOsc.frequency.setTargetAtTime(wail, now, 0.04);
        this.sirenGain.gain.setTargetAtTime(0.025, now, 0.08);
      } else {
        this.sirenGain.gain.setTargetAtTime(0, now, 0.06);
      }
    }
  }

  playJump(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.09);
    gain.gain.setValueAtTime(0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  playLand(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.08);
    gain.gain.setValueAtTime(0.065, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  playHorn(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(340, now);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  playNpcHonk(distMeters: number): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    if (distMeters > 48) return;
    const atten = Math.max(0.15, 1 - distMeters / 48);
    const now = this.ctx.currentTime;
    const pulses = [
      { start: 0, dur: 0.14 },
      { start: 0.2, dur: 0.2 },
    ];
    for (const p of pulses) {
      for (const freq of [392, 493.88]) {
        const osc = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 1150;
        const gain = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now + p.start);
        gain.gain.setValueAtTime(0.036 * atten, now + p.start);
        gain.gain.exponentialRampToValueAtTime(0.0008, now + p.start + p.dur);
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now + p.start);
        osc.stop(now + p.start + p.dur + 0.01);
      }
    }
  }

  playHijack(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(360, now + 0.09);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  playDoorForce(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.07);
    gain.gain.setValueAtTime(0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  playDoorOpen(forced: boolean): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(forced ? 310 : 220, now);
    osc.frequency.exponentialRampToValueAtTime(forced ? 460 : 320, now + 0.09);
    gain.gain.setValueAtTime(0.075, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  playDoorClose(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(125, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.09);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  private crashNoiseBuf: AudioBuffer | null = null;
  private thunderNoiseBuf: AudioBuffer | null = null;

  private ensureNoiseBuffers(): void {
    if (!this.ctx) return;
    if (!this.crashNoiseBuf) {
      const len = Math.floor(this.ctx.sampleRate * 0.34);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      }
      this.crashNoiseBuf = buf;
    }
    if (!this.thunderNoiseBuf) {
      const len = Math.floor(this.ctx.sampleRate * 0.7);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.4);
      }
      this.thunderNoiseBuf = buf;
    }
    if (!this.skidNoiseBuf) {
      const len = Math.floor(this.ctx.sampleRate * 1.0);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.skidNoiseBuf = buf;
    }
  }

  playCrash(severity: number): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    this.ensureNoiseBuffers();
    if (!this.crashNoiseBuf) return;
    const now = this.ctx.currentTime;
    const dur = 0.14 + severity * 0.18;
    const src = this.ctx.createBufferSource();
    src.buffer = this.crashNoiseBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 320 + severity * 520;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.09 + severity * 0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now, 0, dur);
  }

  playThunder(): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    this.ensureNoiseBuffers();
    if (!this.thunderNoiseBuf) return;
    const now = this.ctx.currentTime;
    const dur = 0.7;
    const src = this.ctx.createBufferSource();
    src.buffer = this.thunderNoiseBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 140;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now, 0, dur);
  }

  playMissionChime(success: boolean): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const notes = success ? [523.25, 659.25, 783.99] : [440, 554.37];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const start = this.ctx.currentTime + idx * 0.085;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.07, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.22);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(start);
      osc.stop(start + 0.23);
    });
  }
}
