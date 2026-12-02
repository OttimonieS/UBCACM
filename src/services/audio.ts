import type { StageAudioCueMeta, StageAudioCueName } from '@/types';

/**
 * Memory-Efficient Hybrid Web Audio Sound Engine
 * - Uses a single shared AudioContext, DynamicsCompressorNode, cached Arena Convolver IR,
 *   and shared white/pink noise buffer (~<300 KB RAM).
 * - Synthesizes crisp stadium draw & box animation SFX procedurally in real time.
 * - Supports drop-in custom .mp3/.wav/.ogg overrides via `/sounds/custom-overrides.json`
 *   (0 network 404s when empty `{}`).
 */

type CustomSoundOverrides = Partial<
  Record<StageAudioCueName | 'tension_drone' | 'box_charge_rumble' | 'spin_drum_roll', string>
>;

interface LoopHandle {
  stop: () => void;
}

function normalizeGainValue(raw: number, fallback = 0.85): number {
  if (!Number.isFinite(raw)) return fallback;
  const scaled = raw > 1.01 ? raw / 100 : raw;
  return Math.max(0, Math.min(1, scaled));
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private dryGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbSendGain: GainNode | null = null;
  private sharedNoiseBuffer: AudioBuffer | null = null;

  private isMuted = false;
  private sfxEnabled = true;
  private bgmVolume = 0.65;
  private sfxVolume = 0.85;
  private isPaused = false;

  private lastTickAtMs = 0;
  private lastIntakeAtMs = 0;
  private lastUiClickAtMs = 0;
  private chargeLoop: LoopHandle | null = null;
  private drumRollLoop: LoopHandle | null = null;

  private overridesLoaded = false;
  private overridesPromise: Promise<void> | null = null;
  private customUrls: CustomSoundOverrides = {};
  private decodedBuffers = new Map<string, AudioBuffer>();
  private loadingBuffers = new Map<string, Promise<AudioBuffer | null>>();

  private autoplayBlocked = false;
  private autoplayListeners = new Set<(blocked: boolean) => void>();
  private gestureHookInstalled = false;
  private recentCueLog: Array<{ cue: string; at: number }> = [];
  private cueCounts: Record<string, number> = {};

  private syncWindowTelemetry(): void {
    if (typeof window === 'undefined') return;
    const host = window as unknown as {
      __gbdAudioTelemetry?: {
        cues: Array<{ cue: string; at: number }>;
        cueCounts: () => Record<string, number>;
        ctxState: () => string;
        volume: () => number;
        muted: () => boolean;
        sfxEnabled: () => boolean;
      };
    };
    host.__gbdAudioTelemetry = {
      cues: this.recentCueLog,
      cueCounts: () => ({ ...this.cueCounts }),
      ctxState: () => this.ctx?.state ?? 'uninitialized',
      volume: () => this.sfxVolume,
      muted: () => this.isMuted,
      sfxEnabled: () => this.sfxEnabled,
    };
  }

  private recordCue(cue: string): void {
    this.cueCounts[cue] = (this.cueCounts[cue] ?? 0) + 1;
    this.recentCueLog.push({ cue, at: Date.now() });
    if (this.recentCueLog.length > 128) {
      this.recentCueLog.shift();
    }
    this.syncWindowTelemetry();
  }

  public getRecentCueLog(): Array<{ cue: string; at: number }> {
    return [...this.recentCueLog];
  }

  // -------------------------------------------------------------------------
  // Lifecycle & Audio Graph Initialization (Singleton, Zero Node Leaks)
  // -------------------------------------------------------------------------

  private ensureAudioGraph(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtxCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtxCtor) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtxCtor();

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -13;
      this.compressor.knee.value = 12;
      this.compressor.ratio.value = 4;
      this.compressor.attack.value = 0.004;
      this.compressor.release.value = 0.18;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.resolveOutputGain();

      this.dryGain = this.ctx.createGain();
      this.dryGain.gain.value = 0.94;

      this.reverbSendGain = this.ctx.createGain();
      this.reverbSendGain.gain.value = 0.24;

      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = this.buildArenaImpulseBuffer(this.ctx, 0.85, 2.8);

      this.dryGain.connect(this.masterGain);
      this.reverbSendGain.connect(this.reverbNode);
      this.reverbNode.connect(this.masterGain);

      this.masterGain.connect(this.compressor);
      this.compressor.connect(this.ctx.destination);

      this.sharedNoiseBuffer = this.buildNoiseBuffer(this.ctx, 1.5);

      this.ctx.onstatechange = () => {
        this.updateAutoplayState(this.ctx?.state === 'suspended');
      };
      this.updateAutoplayState(this.ctx.state === 'suspended');
      this.installGestureUnlock();
      this.syncWindowTelemetry();
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx
        .resume()
        .then(() => this.updateAutoplayState(this.ctx?.state === 'suspended'))
        .catch(() => this.updateAutoplayState(true));
    }

    if (!this.overridesLoaded && !this.overridesPromise) {
      void this.loadCustomOverrides();
    }

    return this.ctx;
  }

  private installGestureUnlock(): void {
    if (this.gestureHookInstalled || typeof window === 'undefined') return;
    this.gestureHookInstalled = true;
    const onGesture = () => {
      void this.unlock();
    };
    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('keydown', onGesture, { passive: true });
  }

  private updateAutoplayState(blocked: boolean): void {
    if (this.autoplayBlocked === blocked) return;
    this.autoplayBlocked = blocked;
    this.autoplayListeners.forEach((cb) => cb(blocked));
  }

  public async unlock(): Promise<boolean> {
    const ctx = this.ensureAudioGraph();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        this.updateAutoplayState(true);
        return false;
      }
    }
    const resumed = ctx.state === 'running';
    this.updateAutoplayState(!resumed);
    return resumed;
  }

  public primeContext(): void {
    this.ensureAudioGraph();
  }

  public isAutoplayBlocked(): boolean {
    return this.autoplayBlocked;
  }

  public subscribeAutoplayBlocked(listener: (blocked: boolean) => void): () => void {
    this.autoplayListeners.add(listener);
    listener(this.autoplayBlocked);
    return () => {
      this.autoplayListeners.delete(listener);
    };
  }

  private resolveOutputGain(): number {
    if (this.isMuted || !this.sfxEnabled || this.isPaused) return 0;
    return this.sfxVolume;
  }

  private applyGainSmooth(): void {
    if (!this.ctx || !this.masterGain) return;
    const target = this.resolveOutputGain();
    const now = this.ctx.currentTime;
    try {
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(target, now, 0.015);
    } catch {
      this.masterGain.gain.value = target;
    }
  }

  private isAudible(): boolean {
    return !this.isMuted && this.sfxEnabled && !this.isPaused && this.sfxVolume > 0.001;
  }

  private buildNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    const buf = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      // Warm pink-tinted white noise blends cleanly without harsh highs
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.95 * b2 + white * 0.048;
        data[i] = Math.max(-1, Math.min(1, white * 0.48 + (b0 + b1 + b2) * 1.35));
      }
    }
    return buf;
  }

  private buildArenaImpulseBuffer(
    ctx: AudioContext,
    durationSec: number,
    decay: number
  ): AudioBuffer {
    const len = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const chData = ir.getChannelData(ch);
      let prev = 0;
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, decay);
        const raw = (Math.random() * 2 - 1) * env;
        // Soft low-pass damping so arena tail feels warm, not fizzy
        prev = prev * 0.58 + raw * 0.42;
        chData[i] = prev;
      }
    }
    return ir;
  }

  private connectOutput(node: AudioNode, wetAmount = 0.25): void {
    if (!this.dryGain || !this.reverbSendGain) return;
    node.connect(this.dryGain);
    if (wetAmount > 0.01) {
      if (!this.ctx) return;
      const wetGain = this.ctx.createGain();
      wetGain.gain.value = wetAmount;
      node.connect(wetGain);
      wetGain.connect(this.reverbSendGain);
    }
  }

  // -------------------------------------------------------------------------
  // Optional Custom MP3/WAV Override Support (/sounds/custom-overrides.json)
  // -------------------------------------------------------------------------

  public async loadCustomOverrides(): Promise<void> {
    if (this.overridesPromise) return this.overridesPromise;
    this.overridesPromise = (async () => {
      if (typeof fetch === 'undefined') {
        this.overridesLoaded = true;
        return;
      }
      try {
        const res = await fetch('/sounds/custom-overrides.json', { cache: 'no-store' });
        if (res.ok) {
          const parsed = (await res.json()) as CustomSoundOverrides;
          if (parsed && typeof parsed === 'object') {
            this.customUrls = parsed;
            for (const url of Object.values(parsed)) {
              if (typeof url === 'string' && url.trim()) {
                void this.getOrDecodeCustomBuffer(url.trim());
              }
            }
          }
        }
      } catch {
        // Silent fallback: procedural Web Audio handles everything cleanly
      } finally {
        this.overridesLoaded = true;
      }
    })();
    return this.overridesPromise;
  }

  private async getOrDecodeCustomBuffer(url: string): Promise<AudioBuffer | null> {
    const cached = this.decodedBuffers.get(url);
    if (cached) return cached;
    const inflight = this.loadingBuffers.get(url);
    if (inflight) return inflight;

    const task = (async () => {
      try {
        const ctx = this.ensureAudioGraph();
        if (!ctx) return null;
        const res = await fetch(url);
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arr);
        this.decodedBuffers.set(url, decoded);
        return decoded;
      } catch {
        return null;
      } finally {
        this.loadingBuffers.delete(url);
      }
    })();
    this.loadingBuffers.set(url, task);
    return task;
  }

  private tryPlayCustomOneShot(cueKey: StageAudioCueName, gainScale = 1): boolean {
    const customUrl = this.customUrls[cueKey];
    if (!customUrl || typeof customUrl !== 'string') return false;
    const cached = this.decodedBuffers.get(customUrl);
    if (!cached) {
      // Pre-warm lazily for next trigger while letting DSP handle this immediate beat smoothly
      void this.getOrDecodeCustomBuffer(customUrl);
      return false;
    }
    const ctx = this.ensureAudioGraph();
    if (!ctx) return false;
    const src = ctx.createBufferSource();
    src.buffer = cached;
    const g = ctx.createGain();
    g.gain.value = gainScale;
    src.connect(g);
    this.connectOutput(g, 0.12);
    src.onended = () => {
      src.disconnect();
      g.disconnect();
    };
    src.start(ctx.currentTime);
    return true;
  }

  // -------------------------------------------------------------------------
  // Configuration & Mix Controls
  // -------------------------------------------------------------------------

  public setVolumes(bgm: number, sfx: number): void {
    this.bgmVolume = normalizeGainValue(bgm, 0.65);
    this.sfxVolume = normalizeGainValue(sfx, 0.85);
    this.applyGainSmooth();
  }

  public getVolumes(): { bgm: number; sfx: number } {
    return { bgm: this.bgmVolume, sfx: this.sfxVolume };
  }

  public setMuted(muted: boolean): void {
    this.isMuted = Boolean(muted);
    if (this.isMuted) {
      this.stopAllLoops(false);
    }
    this.applyGainSmooth();
  }

  public toggleMute(): boolean {
    this.setMuted(!this.isMuted);
    return this.isMuted;
  }

  public getMuted(): boolean {
    return this.isMuted;
  }

  public setPaused(paused: boolean): void {
    this.isPaused = Boolean(paused);
    if (this.isPaused) {
      this.stopAllLoops(false);
    }
    this.applyGainSmooth();
  }

  public syncMixConfig(cfg: {
    masterEnabled?: boolean;
    muted?: boolean;
    sfxEnabled?: boolean;
    masterVolume?: number;
    bgmVolume?: number;
  }): void {
    if (typeof cfg.bgmVolume === 'number') {
      this.bgmVolume = normalizeGainValue(cfg.bgmVolume, this.bgmVolume);
    }
    if (typeof cfg.masterVolume === 'number') {
      this.sfxVolume = normalizeGainValue(cfg.masterVolume, this.sfxVolume);
    }
    if (typeof cfg.sfxEnabled === 'boolean') {
      this.sfxEnabled = cfg.sfxEnabled;
    }
    if (typeof cfg.masterEnabled === 'boolean') {
      this.sfxEnabled = this.sfxEnabled && cfg.masterEnabled;
    }
    if (typeof cfg.muted === 'boolean') {
      this.isMuted = cfg.muted;
    }
    if (!this.isAudible()) {
      this.stopAllLoops(false);
    }
    this.applyGainSmooth();
  }

  public stopAllLoops(withFinalAccent = false): void {
    this.stopBoxExplosionTension();
    this.stopSpinDrumRoll(withFinalAccent);
  }

  // -------------------------------------------------------------------------
  // Individual Synthesized Sound Effects
  // -------------------------------------------------------------------------

  public playClick(): void {
    if (!this.isAudible()) return;
    const nowMs = performance.now();
    if (nowMs - this.lastUiClickAtMs < 35) return;
    this.lastUiClickAtMs = nowMs;

    const ctx = this.ensureAudioGraph();
    if (!ctx) return;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1180, t);
    osc.frequency.exponentialRampToValueAtTime(640, t + 0.045);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.11, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);

    osc.connect(g);
    this.connectOutput(g, 0.08);
    osc.onended = () => {
      osc.disconnect();
      g.disconnect();
    };
    osc.start(t);
    osc.stop(t + 0.06);
  }

  public playCountdown(number: number): void {
    if (!this.isAudible()) return;
    if (this.tryPlayCustomOneShot('countdown', 0.9)) return;

    const ctx = this.ensureAudioGraph();
    if (!ctx) return;
    const t = ctx.currentTime;
    const baseHz = number <= 1 ? 659.25 : number === 2 ? 554.37 : 440;

    // 1. Warm broadcast tone
    const osc = ctx.createOscillator();
    const sub = ctx.createOscillator();
    const g = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(baseHz, t);
    sub.type = 'sine';
    sub.frequency.setValueAtTime(baseHz * 0.5, t);

    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.28, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);

    osc.connect(g);
    sub.connect(g);
    this.connectOutput(g, 0.32);

    osc.onended = () => {
      osc.disconnect();
      sub.disconnect();
      g.disconnect();
    };
    osc.start(t);
    sub.start(t);
    osc.stop(t + 0.3);
    sub.stop(t + 0.3);

    // 2. Subtle sub knock attack
    const knock = ctx.createOscillator();
    const kg = ctx.createGain();
    knock.type = 'sine';
    knock.frequency.setValueAtTime(140, t);
    knock.frequency.exponentialRampToValueAtTime(48, t + 0.11);
    kg.gain.setValueAtTime(0.22, t);
    kg.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    knock.connect(kg);
    this.connectOutput(kg, 0.1);
    knock.onended = () => {
      knock.disconnect();
      kg.disconnect();
    };
    knock.start(t);
    knock.stop(t + 0.13);
  }

  public playPrizeWhoosh(): void {
    if (!this.isAudible()) return;
    if (this.tryPlayCustomOneShot('prize_whoosh', 0.85)) return;

    const ctx = this.ensureAudioGraph();
    if (!ctx || !this.sharedNoiseBuffer) return;
    const t = ctx.currentTime;

    const noise = ctx.createBufferSource();
    noise.buffer = this.sharedNoiseBuffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.6;
    bp.frequency.setValueAtTime(240, t);
    bp.frequency.exponentialRampToValueAtTime(1450, t + 0.36);
    bp.frequency.exponentialRampToValueAtTime(420, t + 0.78);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.24, t + 0.24);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.82);

    noise.connect(bp);
    bp.connect(g);
    this.connectOutput(g, 0.35);
    noise.onended = () => {
      noise.disconnect();
      bp.disconnect();
      g.disconnect();
    };
    noise.start(t, Math.random() * 0.3, 0.85);

    // Gentle airy shimmer fifth
    [523.25, 783.99].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const sg = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t + idx * 0.06);
      sg.gain.setValueAtTime(0.0001, t + idx * 0.06);
      sg.gain.linearRampToValueAtTime(0.06, t + 0.18);
      sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.75);
      osc.connect(sg);
      this.connectOutput(sg, 0.45);
      osc.onended = () => {
        osc.disconnect();
        sg.disconnect();
      };
      osc.start(t + idx * 0.06);
      osc.stop(t + 0.78);
    });
  }

  public playBoxLanding(isGrand = false): void {
    if (!this.isAudible()) return;
    if (this.tryPlayCustomOneShot('box_landing', isGrand ? 1 : 0.88)) return;

    const ctx = this.ensureAudioGraph();
    if (!ctx || !this.sharedNoiseBuffer) return;
    const t = ctx.currentTime;

    // 1. Heavy stadium sub-thump
    const body = ctx.createOscillator();
    const bg = ctx.createGain();
    body.type = 'sine';
    body.frequency.setValueAtTime(isGrand ? 150 : 132, t);
    body.frequency.exponentialRampToValueAtTime(34, t + 0.28);
    bg.gain.setValueAtTime(0.0001, t);
    bg.gain.linearRampToValueAtTime(isGrand ? 0.56 : 0.46, t + 0.008);
    bg.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);

    body.connect(bg);
    this.connectOutput(bg, 0.22);
    body.onended = () => {
      body.disconnect();
      bg.disconnect();
    };
    body.start(t);
    body.stop(t + 0.38);

    // 2. Tactile box base knock transient
    const noise = ctx.createBufferSource();
    noise.buffer = this.sharedNoiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(420, t);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.32, t);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.085);
    noise.connect(lp);
    lp.connect(ng);
    this.connectOutput(ng, 0.2);
    noise.onended = () => {
      noise.disconnect();
      lp.disconnect();
      ng.disconnect();
    };
    noise.start(t, 0, 0.1);

    // 3. Soft rebound bounce thud at +0.16s
    const bounce = ctx.createOscillator();
    const bng = ctx.createGain();
    bounce.type = 'sine';
    bounce.frequency.setValueAtTime(105, t + 0.16);
    bounce.frequency.exponentialRampToValueAtTime(44, t + 0.28);
    bng.gain.setValueAtTime(0.0001, t + 0.16);
    bng.gain.linearRampToValueAtTime(0.18, t + 0.17);
    bng.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
    bounce.connect(bng);
    this.connectOutput(bng, 0.18);
    bounce.onended = () => {
      bounce.disconnect();
      bng.disconnect();
    };
    bounce.start(t + 0.16);
    bounce.stop(t + 0.34);

    if (isGrand) {
      // Golden shockwave bell bloom on Grand Prize landing
      [261.63, 392.0, 783.99].forEach((freq, idx) => {
        const chime = ctx.createOscillator();
        const cg = ctx.createGain();
        chime.type = 'sine';
        chime.frequency.setValueAtTime(freq, t);
        cg.gain.setValueAtTime(0.0001, t);
        cg.gain.linearRampToValueAtTime(0.075 / (idx + 1), t + 0.02);
        cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);
        chime.connect(cg);
        this.connectOutput(cg, 0.5);
        chime.onended = () => {
          chime.disconnect();
          cg.disconnect();
        };
        chime.start(t);
        chime.stop(t + 0.68);
      });
    }
  }

  public playCardIntakeWhoosh(): void {
    if (!this.isAudible()) return;
    const nowMs = performance.now();
    if (nowMs - this.lastIntakeAtMs < 650) return;
    this.lastIntakeAtMs = nowMs;

    if (this.tryPlayCustomOneShot('card_intake_whoosh', 0.8)) return;

    const ctx = this.ensureAudioGraph();
    if (!ctx || !this.sharedNoiseBuffer) return;
    const t = ctx.currentTime;

    const noise = ctx.createBufferSource();
    noise.buffer = this.sharedNoiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 2.2;
    bp.frequency.setValueAtTime(360, t);
    bp.frequency.exponentialRampToValueAtTime(1750, t + 0.55);
    bp.frequency.exponentialRampToValueAtTime(520, t + 1.05);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.22, t + 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.08);

    noise.connect(bp);
    bp.connect(g);
    this.connectOutput(g, 0.4);
    noise.onended = () => {
      noise.disconnect();
      bp.disconnect();
      g.disconnect();
    };
    noise.start(t, 0.1, 1.12);
  }

  public playBoxSealSnap(): void {
    if (!this.isAudible()) return;
    if (this.tryPlayCustomOneShot('box_seal_snap', 0.9)) return;

    const ctx = this.ensureAudioGraph();
    if (!ctx || !this.sharedNoiseBuffer) return;
    const t = ctx.currentTime;

    // Weighted chest lid thud + clasp click
    const thud = ctx.createOscillator();
    const tg = ctx.createGain();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(220, t);
    thud.frequency.exponentialRampToValueAtTime(68, t + 0.09);
    tg.gain.setValueAtTime(0.32, t);
    tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
    thud.connect(tg);
    this.connectOutput(tg, 0.18);
    thud.onended = () => {
      thud.disconnect();
      tg.disconnect();
    };
    thud.start(t);
    thud.stop(t + 0.12);

    const clasp = ctx.createBufferSource();
    clasp.buffer = this.sharedNoiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(1950, t);
    hp.Q.value = 3.2;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.24, t);
    cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
    clasp.connect(hp);
    hp.connect(cg);
    this.connectOutput(cg, 0.12);
    clasp.onended = () => {
      clasp.disconnect();
      hp.disconnect();
      cg.disconnect();
    };
    clasp.start(t, 0.2, 0.06);
  }

  /**
   * Shaking box building pressure / "box wants to explode" charge loop
   */
  public startBoxExplosionTension(durationSec = 2.0, isGrand = false): void {
    this.stopBoxExplosionTension();
    if (!this.isAudible()) return;

    const ctx = this.ensureAudioGraph();
    if (!ctx || !this.sharedNoiseBuffer) return;

    const customUrl = this.customUrls.box_charge_rumble;
    if (customUrl && this.decodedBuffers.has(customUrl)) {
      const buf = this.decodedBuffers.get(customUrl)!;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, ctx.currentTime);
      g.gain.linearRampToValueAtTime(0.5, ctx.currentTime + 0.25);
      src.connect(g);
      this.connectOutput(g, 0.2);
      src.start();
      this.chargeLoop = {
        stop: () => {
          try {
            const now = ctx.currentTime;
            g.gain.cancelScheduledValues(now);
            g.gain.setTargetAtTime(0.0001, now, 0.03);
            src.stop(now + 0.08);
          } catch {
            // ignore
          }
        },
      };
      return;
    }

    const dur = Math.max(0.6, Math.min(12, durationSec));
    const t = ctx.currentTime;

    // 1. Sub-bass pressure rumble + accelerating tremolo shudder
    const bass = ctx.createOscillator();
    const saw = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const rumbleGain = ctx.createGain();
    const lfo = ctx.createOscillator();
    const lfoDepth = ctx.createGain();

    bass.type = 'triangle';
    bass.frequency.setValueAtTime(52, t);
    bass.frequency.exponentialRampToValueAtTime(isGrand ? 128 : 108, t + dur);

    saw.type = 'sawtooth';
    saw.frequency.setValueAtTime(104, t);
    saw.frequency.exponentialRampToValueAtTime(isGrand ? 256 : 216, t + dur);

    lp.type = 'lowpass';
    lp.Q.value = 3.6;
    lp.frequency.setValueAtTime(150, t);
    lp.frequency.exponentialRampToValueAtTime(980, t + dur);

    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(6.5, t);
    lfo.frequency.exponentialRampToValueAtTime(22, t + dur);
    lfoDepth.gain.value = 0.09;

    rumbleGain.gain.setValueAtTime(0.001, t);
    rumbleGain.gain.linearRampToValueAtTime(isGrand ? 0.24 : 0.19, t + Math.min(0.4, dur * 0.35));
    rumbleGain.gain.linearRampToValueAtTime(isGrand ? 0.34 : 0.28, t + dur);

    lfo.connect(lfoDepth);
    lfoDepth.connect(rumbleGain.gain);

    bass.connect(lp);
    saw.connect(lp);
    lp.connect(rumbleGain);
    this.connectOutput(rumbleGain, 0.22);

    bass.start(t);
    saw.start(t);
    lfo.start(t);

    // 2. Energy seam crackle / rattling box shimmer noise riser
    const noise = ctx.createBufferSource();
    noise.buffer = this.sharedNoiseBuffer;
    noise.loop = true;
    const nFilter = ctx.createBiquadFilter();
    nFilter.type = 'bandpass';
    nFilter.Q.value = 2.4;
    nFilter.frequency.setValueAtTime(320, t);
    nFilter.frequency.exponentialRampToValueAtTime(2800, t + dur);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.001, t);
    nGain.gain.linearRampToValueAtTime(0.16, t + dur * 0.9);

    noise.connect(nFilter);
    nFilter.connect(nGain);
    this.connectOutput(nGain, 0.3);
    noise.start(t);

    // 3. Rhythmic accelerating wooden/pressure shake pulses until stopped
    let nextRattleMs = performance.now();
    let progress = 0;
    const intervalId = window.setInterval(() => {
      if (!this.isAudible() || !this.ctx) return;
      const nowMs = performance.now();
      if (nowMs < nextRattleMs) return;
      progress = Math.min(1, progress + 0.08);
      const stepDelay = 175 - progress * 105; // speeds up from 175ms -> 70ms as pressure peaks
      nextRattleMs = nowMs + stepDelay;

      const rt = this.ctx.currentTime;
      const pulse = this.ctx.createOscillator();
      const pg = this.ctx.createGain();
      pulse.type = 'triangle';
      pulse.frequency.setValueAtTime(165 + progress * 140, rt);
      pulse.frequency.exponentialRampToValueAtTime(75, rt + 0.045);
      pg.gain.setValueAtTime(0.06 + progress * 0.08, rt);
      pg.gain.exponentialRampToValueAtTime(0.0001, rt + 0.05);
      pulse.connect(pg);
      this.connectOutput(pg, 0.12);
      pulse.onended = () => {
        pulse.disconnect();
        pg.disconnect();
      };
      pulse.start(rt);
      pulse.stop(rt + 0.055);
    }, 32);

    let stopped = false;
    this.chargeLoop = {
      stop: () => {
        if (stopped) return;
        stopped = true;
        window.clearInterval(intervalId);
        const now = ctx.currentTime;
        try {
          rumbleGain.gain.cancelScheduledValues(now);
          rumbleGain.gain.setTargetAtTime(0.0001, now, 0.02);
          nGain.gain.cancelScheduledValues(now);
          nGain.gain.setTargetAtTime(0.0001, now, 0.02);
          const stopAt = now + 0.07;
          bass.stop(stopAt);
          saw.stop(stopAt);
          lfo.stop(stopAt);
          noise.stop(stopAt);
          window.setTimeout(() => {
            bass.disconnect();
            saw.disconnect();
            lfo.disconnect();
            lfoDepth.disconnect();
            lp.disconnect();
            rumbleGain.disconnect();
            noise.disconnect();
            nFilter.disconnect();
            nGain.disconnect();
          }, 110);
        } catch {
          // ignore if context closed
        }
      },
    };
  }

  public stopBoxExplosionTension(): void {
    if (this.chargeLoop) {
      this.chargeLoop.stop();
      this.chargeLoop = null;
    }
  }

  /**
   * Crisp cork/latch POP! + bright opening shimmer when the box lid pops off
   */
  public playBoxPop(isGrand = false): void {
    this.stopBoxExplosionTension();
    if (!this.isAudible()) return;
    if (this.tryPlayCustomOneShot('box_pop', isGrand ? 1 : 0.92)) return;

    const ctx = this.ensureAudioGraph();
    if (!ctx || !this.sharedNoiseBuffer) return;
    const t = ctx.currentTime;

    // 1. Acoustic cork/lid POP (rapid upward pitch sweep + clean cutoff)
    const pop = ctx.createOscillator();
    const popGain = ctx.createGain();
    pop.type = 'sine';
    pop.frequency.setValueAtTime(145, t);
    pop.frequency.exponentialRampToValueAtTime(620, t + 0.026);
    pop.frequency.exponentialRampToValueAtTime(240, t + 0.07);
    popGain.gain.setValueAtTime(0.0001, t);
    popGain.gain.linearRampToValueAtTime(0.46, t + 0.005);
    popGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.085);
    pop.connect(popGain);
    this.connectOutput(popGain, 0.25);
    pop.onended = () => {
      pop.disconnect();
      popGain.disconnect();
    };
    pop.start(t);
    pop.stop(t + 0.095);

    // 2. Crisp air pressure snap transient
    const snap = ctx.createBufferSource();
    snap.buffer = this.sharedNoiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(2100, t);
    hp.Q.value = 1.8;
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.32, t);
    sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.065);
    snap.connect(hp);
    hp.connect(sg);
    this.connectOutput(sg, 0.28);
    snap.onended = () => {
      snap.disconnect();
      hp.disconnect();
      sg.disconnect();
    };
    snap.start(t, 0.05, 0.08);

    // 3. Chest-open golden light bloom chord
    const notes = isGrand ? [523.25, 659.25, 783.99, 1046.5] : [523.25, 783.99, 1046.5];
    notes.forEach((hz, idx) => {
      const shimmer = ctx.createOscillator();
      const cg = ctx.createGain();
      shimmer.type = 'sine';
      shimmer.frequency.setValueAtTime(hz, t + idx * 0.022);
      cg.gain.setValueAtTime(0.0001, t + idx * 0.022);
      cg.gain.linearRampToValueAtTime(isGrand ? 0.11 : 0.08, t + 0.05 + idx * 0.022);
      cg.gain.exponentialRampToValueAtTime(0.0001, t + (isGrand ? 0.85 : 0.55));
      shimmer.connect(cg);
      this.connectOutput(cg, 0.5);
      shimmer.onended = () => {
        shimmer.disconnect();
        cg.disconnect();
      };
      shimmer.start(t + idx * 0.022);
      shimmer.stop(t + (isGrand ? 0.9 : 0.6));
    });
  }

  public playBoxExplosion(isGrand = false): void {
    this.stopBoxExplosionTension();
    if (!this.isAudible()) return;
    if (this.tryPlayCustomOneShot('box_explosion', 0.95)) return;

    const ctx = this.ensureAudioGraph();
    if (!ctx || !this.sharedNoiseBuffer) return;
    const t = ctx.currentTime;

    // 1. Sub-drop explosion impact
    const sub = ctx.createOscillator();
    const sg = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(170, t);
    sub.frequency.exponentialRampToValueAtTime(28, t + 0.62);
    sg.gain.setValueAtTime(0.001, t);
    sg.gain.linearRampToValueAtTime(isGrand ? 0.65 : 0.54, t + 0.01);
    sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.68);
    sub.connect(sg);
    this.connectOutput(sg, 0.25);
    sub.onended = () => {
      sub.disconnect();
      sg.disconnect();
    };
    sub.start(t);
    sub.stop(t + 0.72);

    // 2. Broadband blast air burst sweeping low
    const burst = ctx.createBufferSource();
    burst.buffer = this.sharedNoiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(4200, t);
    lp.frequency.exponentialRampToValueAtTime(210, t + 0.58);
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.45, t);
    bg.gain.exponentialRampToValueAtTime(0.0001, t + 0.62);
    burst.connect(lp);
    lp.connect(bg);
    this.connectOutput(bg, 0.48);
    burst.onended = () => {
      burst.disconnect();
      lp.disconnect();
      bg.disconnect();
    };
    burst.start(t, 0.15, 0.65);

    // Also layer tactile pop punch at onset
    this.playBoxPop(isGrand);
  }

  /**
   * Fast sweeping air WHOOSH when cards emerge / zoom out from inside the box
   */
  public playCardOutWhoosh(isMulti = false): void {
    if (!this.isAudible()) return;
    if (this.tryPlayCustomOneShot('card_out_whoosh', 0.9)) return;

    const ctx = this.ensureAudioGraph();
    if (!ctx || !this.sharedNoiseBuffer) return;
    const t = ctx.currentTime;

    const triggerSingleWhoosh = (offsetSec: number, gainAmt: number, startHz: number, peakHz: number) => {
      const ws = t + offsetSec;
      const noise = ctx.createBufferSource();
      noise.buffer = this.sharedNoiseBuffer!;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.9;
      bp.frequency.setValueAtTime(startHz, ws);
      bp.frequency.exponentialRampToValueAtTime(peakHz, ws + 0.16);
      bp.frequency.exponentialRampToValueAtTime(540, ws + 0.42);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, ws);
      g.gain.linearRampToValueAtTime(gainAmt, ws + 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, ws + 0.44);

      noise.connect(bp);
      bp.connect(g);
      this.connectOutput(g, 0.36);
      noise.onended = () => {
        noise.disconnect();
        bp.disconnect();
        g.disconnect();
      };
      noise.start(ws, 0.25, 0.46);
    };

    triggerSingleWhoosh(0, 0.34, 320, 2600);
    if (isMulti) {
      // Staggered multi-card air slice echo
      triggerSingleWhoosh(0.09, 0.22, 420, 2900);
    }

    // Subtle rising swoosh tone
    const swoop = ctx.createOscillator();
    const sg = ctx.createGain();
    swoop.type = 'sine';
    swoop.frequency.setValueAtTime(220, t);
    swoop.frequency.exponentialRampToValueAtTime(680, t + 0.28);
    sg.gain.setValueAtTime(0.0001, t);
    sg.gain.linearRampToValueAtTime(0.11, t + 0.08);
    sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
    swoop.connect(sg);
    this.connectOutput(sg, 0.35);
    swoop.onended = () => {
      swoop.disconnect();
      sg.disconnect();
    };
    swoop.start(t);
    swoop.stop(t + 0.36);
  }

  /**
   * Crisp odometer mechanical wheel click as digits roll.
   * Globally throttled (>= 38ms) so even 9-card Multi-Draw spins stay ultra-clean and low-CPU!
   */
  public playNumberTick(speedMultiplierOrFocusing: number | boolean = false): void {
    if (!this.isAudible()) return;
    const nowMs = performance.now();
    if (nowMs - this.lastTickAtMs < 38) return;
    this.lastTickAtMs = nowMs;

    if (this.tryPlayCustomOneShot('spin_tick', 0.65)) return;

    const ctx = this.ensureAudioGraph();
    if (!ctx || !this.sharedNoiseBuffer) return;
    const t = ctx.currentTime;
    const isFocusing =
      typeof speedMultiplierOrFocusing === 'boolean'
        ? speedMultiplierOrFocusing
        : speedMultiplierOrFocusing < 0.7;

    // 1. Short crisp mechanical pin ping
    const ping = ctx.createOscillator();
    const pg = ctx.createGain();
    ping.type = 'triangle';
    const baseHz = isFocusing ? 1480 : 1240 + Math.random() * 140;
    ping.frequency.setValueAtTime(baseHz, t);
    ping.frequency.exponentialRampToValueAtTime(baseHz * 0.62, t + 0.022);
    pg.gain.setValueAtTime(0.0001, t);
    pg.gain.linearRampToValueAtTime(isFocusing ? 0.14 : 0.1, t + 0.002);
    pg.gain.exponentialRampToValueAtTime(0.0001, t + 0.026);
    ping.connect(pg);
    this.connectOutput(pg, 0.08);
    ping.onended = () => {
      ping.disconnect();
      pg.disconnect();
    };
    ping.start(t);
    ping.stop(t + 0.03);

    // 2. Micro transient air tick
    const tick = ctx.createBufferSource();
    tick.buffer = this.sharedNoiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(2400, t);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(0.08, t);
    tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.015);
    tick.connect(hp);
    hp.connect(tg);
    this.connectOutput(tg, 0.05);
    tick.onended = () => {
      tick.disconnect();
      hp.disconnect();
      tg.disconnect();
    };
    tick.start(t, (Math.random() * 0.8) % 0.8, 0.02);
  }

  /**
   * Lookahead Web Audio Snare + Tympani Drum Roll while numbers are spinning!
   */
  public startSpinDrumRoll(durationSec = 4.0): void {
    this.stopSpinDrumRoll(false);
    if (!this.isAudible()) return;

    const ctx = this.ensureAudioGraph();
    if (!ctx || !this.sharedNoiseBuffer) return;

    const customUrl = this.customUrls.spin_drum_roll;
    if (customUrl && this.decodedBuffers.has(customUrl)) {
      const buf = this.decodedBuffers.get(customUrl)!;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, ctx.currentTime);
      g.gain.linearRampToValueAtTime(0.55, ctx.currentTime + 0.15);
      src.connect(g);
      this.connectOutput(g, 0.22);
      src.start();
      this.drumRollLoop = {
        stop: () => {
          try {
            const now = ctx.currentTime;
            g.gain.cancelScheduledValues(now);
            g.gain.setTargetAtTime(0.0001, now, 0.025);
            src.stop(now + 0.08);
          } catch {
            // ignore
          }
        },
      };
      return;
    }

    const totalSec = Math.max(0.8, Math.min(18, durationSec));
    const startedAtCtx = ctx.currentTime;
    let nextStrokeTime = startedAtCtx + 0.01;
    let strokeCount = 0;

    // Subtle underlying warm tympani roll bed
    const tymp = ctx.createOscillator();
    const tympGain = ctx.createGain();
    tymp.type = 'sine';
    tymp.frequency.setValueAtTime(82, startedAtCtx);
    tymp.frequency.linearRampToValueAtTime(98, startedAtCtx + totalSec);
    tympGain.gain.setValueAtTime(0.0001, startedAtCtx);
    tympGain.gain.linearRampToValueAtTime(0.075, startedAtCtx + 0.35);
    tympGain.gain.linearRampToValueAtTime(0.14, startedAtCtx + totalSec);
    tymp.connect(tympGain);
    this.connectOutput(tympGain, 0.25);
    tymp.start(startedAtCtx);

    const scheduleSnareStroke = (hitTime: number, velocity: number, isDoubleBounce: boolean) => {
      if (!this.sharedNoiseBuffer) return;
      // Snare wires burst
      const snare = ctx.createBufferSource();
      snare.buffer = this.sharedNoiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(isDoubleBounce ? 2100 : 1850, hitTime);
      bp.Q.value = 1.15;

      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.0001, hitTime);
      sg.gain.linearRampToValueAtTime(velocity * 0.21, hitTime + 0.003);
      sg.gain.exponentialRampToValueAtTime(0.0001, hitTime + 0.055);

      snare.connect(bp);
      bp.connect(sg);
      this.connectOutput(sg, 0.24);
      snare.onended = () => {
        snare.disconnect();
        bp.disconnect();
        sg.disconnect();
      };
      snare.start(hitTime, (strokeCount * 0.13) % 0.9, 0.065);

      // Drum skin body resonance
      if (!isDoubleBounce) {
        const body = ctx.createOscillator();
        const bg = ctx.createGain();
        body.type = 'triangle';
        body.frequency.setValueAtTime(195 + (strokeCount % 3) * 8, hitTime);
        body.frequency.exponentialRampToValueAtTime(125, hitTime + 0.032);
        bg.gain.setValueAtTime(velocity * 0.11, hitTime);
        bg.gain.exponentialRampToValueAtTime(0.0001, hitTime + 0.04);
        body.connect(bg);
        this.connectOutput(bg, 0.15);
        body.onended = () => {
          body.disconnect();
          bg.disconnect();
        };
        body.start(hitTime);
        body.stop(hitTime + 0.045);
      }
    };

    const scheduleLookahead = () => {
      if (!this.isAudible() || !this.ctx) return;
      const horizon = this.ctx.currentTime + 0.12;
      while (nextStrokeTime < horizon) {
        const elapsed = Math.max(0, nextStrokeTime - startedAtCtx);
        const progress = Math.min(1, elapsed / totalSec);
        const vel = 0.55 + progress * 0.52;
        const isBounce = strokeCount % 2 === 1;
        scheduleSnareStroke(nextStrokeTime, isBounce ? vel * 0.78 : vel, isBounce);
        strokeCount += 1;
        // Organic double-stroke spacing (~15 strokes/sec speeding slightly toward climax)
        const spacing = (isBounce ? 0.058 : 0.068) * (1.04 - progress * 0.22);
        nextStrokeTime += spacing;
      }
    };

    scheduleLookahead();
    const timerId = window.setInterval(scheduleLookahead, 40);

    let stopped = false;
    this.drumRollLoop = {
      stop: () => {
        if (stopped) return;
        stopped = true;
        window.clearInterval(timerId);
        const now = ctx.currentTime;
        try {
          tympGain.gain.cancelScheduledValues(now);
          tympGain.gain.setTargetAtTime(0.0001, now, 0.025);
          tymp.stop(now + 0.08);
          window.setTimeout(() => {
            tymp.disconnect();
            tympGain.disconnect();
          }, 110);
        } catch {
          // ignore
        }
      },
    };
  }

  public stopSpinDrumRoll(withLockAccent = false): void {
    if (this.drumRollLoop) {
      this.drumRollLoop.stop();
      this.drumRollLoop = null;
      if (withLockAccent && this.isAudible()) {
        this.playRevealImpact(false);
      }
    }
  }

  public startTensionDrone(): void {
    this.startSpinDrumRoll(2.5);
  }

  public stopTensionDrone(): void {
    this.stopSpinDrumRoll(false);
  }

  /**
   * Ascending mechanical latch + bell ping as each digit column locks (0..5)
   */
  public playDigitLock(columnIndex = 0, totalColumns = 6): void {
    if (!this.isAudible()) return;
    if (this.tryPlayCustomOneShot('digit_lock', 0.85)) return;

    const ctx = this.ensureAudioGraph();
    if (!ctx) return;
    const t = ctx.currentTime;
    const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66];
    const safeIdx = Math.max(0, Math.min(scale.length - 1, Math.round(columnIndex)));
    const freq = scale[safeIdx];
    const isFinal = columnIndex >= totalColumns - 1;

    // 1. Crisp lock latch click
    const latch = ctx.createOscillator();
    const lg = ctx.createGain();
    latch.type = 'triangle';
    latch.frequency.setValueAtTime(340 + safeIdx * 35, t);
    latch.frequency.exponentialRampToValueAtTime(110, t + 0.045);
    lg.gain.setValueAtTime(0.24, t);
    lg.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
    latch.connect(lg);
    this.connectOutput(lg, 0.14);
    latch.onended = () => {
      latch.disconnect();
      lg.disconnect();
    };
    latch.start(t);
    latch.stop(t + 0.06);

    // 2. Tuned bell harmonic confirm
    const chime = ctx.createOscillator();
    const cg = ctx.createGain();
    chime.type = 'sine';
    chime.frequency.setValueAtTime(freq, t);
    cg.gain.setValueAtTime(0.0001, t);
    cg.gain.linearRampToValueAtTime(isFinal ? 0.2 : 0.13, t + 0.006);
    cg.gain.exponentialRampToValueAtTime(0.0001, t + (isFinal ? 0.34 : 0.18));
    chime.connect(cg);
    this.connectOutput(cg, 0.35);
    chime.onended = () => {
      chime.disconnect();
      cg.disconnect();
    };
    chime.start(t);
    chime.stop(t + (isFinal ? 0.36 : 0.2));
  }

  /**
   * Dramatic stadium number-revealing hit & harmonic bloom (`WINNER_REVEAL`)
   */
  public playRevealImpact(isGrand = false): void {
    this.stopSpinDrumRoll(false);
    if (!this.isAudible()) return;
    if (this.tryPlayCustomOneShot('number_reveal', isGrand ? 1 : 0.92)) return;

    const ctx = this.ensureAudioGraph();
    if (!ctx || !this.sharedNoiseBuffer) return;
    const t = ctx.currentTime;

    // 1. Stadium reveal sub hit
    const boom = ctx.createOscillator();
    const bg = ctx.createGain();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(130, t);
    boom.frequency.exponentialRampToValueAtTime(36, t + 0.45);
    bg.gain.setValueAtTime(0.001, t);
    bg.gain.linearRampToValueAtTime(isGrand ? 0.56 : 0.44, t + 0.01);
    bg.gain.exponentialRampToValueAtTime(0.0001, t + 0.52);
    boom.connect(bg);
    this.connectOutput(bg, 0.3);
    boom.onended = () => {
      boom.disconnect();
      bg.disconnect();
    };
    boom.start(t);
    boom.stop(t + 0.55);

    // 2. Crisp cymbal shimmer wash
    const wash = ctx.createBufferSource();
    wash.buffer = this.sharedNoiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(3600, t);
    const wg = ctx.createGain();
    wg.gain.setValueAtTime(0.18, t);
    wg.gain.exponentialRampToValueAtTime(0.0001, t + 0.85);
    wash.connect(hp);
    hp.connect(wg);
    this.connectOutput(wg, 0.55);
    wash.onended = () => {
      wash.disconnect();
      hp.disconnect();
      wg.disconnect();
    };
    wash.start(t, 0, 0.9);

    // 3. Resonant reveal chord (C5-G5-C6-E6)
    const chord = isGrand ? [261.63, 392.0, 523.25, 659.25, 1046.5] : [261.63, 392.0, 523.25, 659.25];
    chord.forEach((hz, idx) => {
      const voice = ctx.createOscillator();
      const vg = ctx.createGain();
      voice.type = idx === 0 ? 'triangle' : 'sine';
      voice.frequency.setValueAtTime(hz, t);
      vg.gain.setValueAtTime(0.0001, t);
      vg.gain.linearRampToValueAtTime(0.11 / (idx * 0.35 + 1), t + 0.025 + idx * 0.015);
      vg.gain.exponentialRampToValueAtTime(0.0001, t + (isGrand ? 1.35 : 0.95));
      voice.connect(vg);
      this.connectOutput(vg, 0.48);
      voice.onended = () => {
        voice.disconnect();
        vg.disconnect();
      };
      voice.start(t);
      voice.stop(t + (isGrand ? 1.4 : 1.0));
    });
  }

  /**
   * Victory Celebration Fanfare when Operator presses "Pemenang" -> WINNER_CONFIRMED
   */
  public playCelebrationChime(isGrand = false): void {
    this.stopAllLoops(false);
    if (!this.isAudible()) return;
    const customCue: StageAudioCueName = isGrand ? 'grand_winner_fanfare' : 'winner_fanfare';
    if (this.tryPlayCustomOneShot(customCue, 1)) return;
    if (isGrand && this.tryPlayCustomOneShot('winner_fanfare', 1)) return;

    const ctx = this.ensureAudioGraph();
    if (!ctx) return;
    const t = ctx.currentTime;

    // Bright fanfare arpeggio: G4 -> C5 -> E5 -> G5 -> C6!
    const arpeggio = isGrand
      ? [
          { hz: 392.0, at: 0, dur: 0.22 },
          { hz: 523.25, at: 0.1, dur: 0.22 },
          { hz: 659.25, at: 0.2, dur: 0.24 },
          { hz: 783.99, at: 0.32, dur: 0.24 },
          { hz: 1046.5, at: 0.44, dur: 1.35 },
        ]
      : [
          { hz: 523.25, at: 0, dur: 0.18 },
          { hz: 659.25, at: 0.1, dur: 0.18 },
          { hz: 783.99, at: 0.2, dur: 0.2 },
          { hz: 1046.5, at: 0.32, dur: 1.05 },
        ];

    arpeggio.forEach(({ hz, at, dur }) => {
      const start = t + at;
      const osc = ctx.createOscillator();
      const harm = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const g = ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(hz, start);
      harm.type = 'triangle';
      harm.frequency.setValueAtTime(hz * 0.5, start);

      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(3400, start);
      lp.frequency.exponentialRampToValueAtTime(1600, start + dur);

      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(0.14, start + 0.018);
      g.gain.exponentialRampToValueAtTime(0.0001, start + dur);

      osc.connect(lp);
      harm.connect(lp);
      lp.connect(g);
      this.connectOutput(g, 0.45);
      osc.onended = () => {
        osc.disconnect();
        harm.disconnect();
        lp.disconnect();
        g.disconnect();
      };
      osc.start(start);
      harm.start(start);
      osc.stop(start + dur + 0.03);
      harm.stop(start + dur + 0.03);
    });

    // Sustaining warm brass triumph triad at climax
    const climaxAt = t + (isGrand ? 0.44 : 0.32);
    [261.63, 329.63, 392.0, 523.25].forEach((hz) => {
      const pad = ctx.createOscillator();
      const pg = ctx.createGain();
      pad.type = 'triangle';
      pad.frequency.setValueAtTime(hz, climaxAt);
      pg.gain.setValueAtTime(0.0001, climaxAt);
      pg.gain.linearRampToValueAtTime(0.085, climaxAt + 0.04);
      pg.gain.exponentialRampToValueAtTime(0.0001, climaxAt + (isGrand ? 1.5 : 1.05));
      pad.connect(pg);
      this.connectOutput(pg, 0.52);
      pad.onended = () => {
        pad.disconnect();
        pg.disconnect();
      };
      pad.start(climaxAt);
      pad.stop(climaxAt + (isGrand ? 1.55 : 1.1));
    });
  }

  public playConfettiPop(): void {
    if (!this.isAudible()) return;
    if (this.tryPlayCustomOneShot('confetti_pop', 0.85)) return;

    const ctx = this.ensureAudioGraph();
    if (!ctx || !this.sharedNoiseBuffer) return;
    const t = ctx.currentTime;

    [0, 0.09].forEach((delay, idx) => {
      const at = t + delay;
      const pop = ctx.createOscillator();
      const pg = ctx.createGain();
      pop.type = 'sine';
      pop.frequency.setValueAtTime(175 + idx * 45, at);
      pop.frequency.exponentialRampToValueAtTime(480, at + 0.025);
      pg.gain.setValueAtTime(0.24, at);
      pg.gain.exponentialRampToValueAtTime(0.0001, at + 0.075);
      pop.connect(pg);
      this.connectOutput(pg, 0.3);
      pop.onended = () => {
        pop.disconnect();
        pg.disconnect();
      };
      pop.start(at);
      pop.stop(at + 0.08);

      const fizz = ctx.createBufferSource();
      fizz.buffer = this.sharedNoiseBuffer!;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(2800, at);
      const fg = ctx.createGain();
      fg.gain.setValueAtTime(0.14, at);
      fg.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
      fizz.connect(hp);
      hp.connect(fg);
      this.connectOutput(fg, 0.4);
      fizz.onended = () => {
        fizz.disconnect();
        hp.disconnect();
        fg.disconnect();
      };
      fizz.start(at, 0.1 * idx, 0.24);
    });
  }

  // -------------------------------------------------------------------------
  // Unified Cue Dispatcher (keeps UI animation components decoupled)
  // -------------------------------------------------------------------------

  public cueStageEvent(cue: StageAudioCueName, meta: StageAudioCueMeta = {}): void {
    this.recordCue(cue);
    switch (cue) {
      case 'countdown':
        this.playCountdown(meta.countdownNumber ?? 3);
        break;
      case 'prize_whoosh':
        this.playPrizeWhoosh();
        break;
      case 'box_landing':
        this.playBoxLanding(Boolean(meta.isGrand));
        break;
      case 'card_intake_whoosh':
        this.playCardIntakeWhoosh();
        break;
      case 'box_seal_snap':
        this.playBoxSealSnap();
        break;
      case 'box_charge_rumble_start':
        this.startBoxExplosionTension(meta.durationSec ?? 2.2, Boolean(meta.isGrand));
        break;
      case 'box_charge_rumble_stop':
        this.stopBoxExplosionTension();
        break;
      case 'box_pop':
        this.playBoxPop(Boolean(meta.isGrand));
        break;
      case 'box_explosion':
        this.playBoxExplosion(Boolean(meta.isGrand));
        break;
      case 'card_out_whoosh':
        this.playCardOutWhoosh(Boolean(meta.isMulti));
        break;
      case 'spin_tick':
        this.playNumberTick(Boolean(meta.isFocusing));
        break;
      case 'spin_drum_roll_start':
        this.startSpinDrumRoll(meta.durationSec ?? 4.0);
        break;
      case 'spin_drum_roll_stop':
        this.stopSpinDrumRoll(Boolean(meta.withLockAccent));
        break;
      case 'digit_lock':
        this.playDigitLock(meta.columnIndex ?? 0, meta.totalColumns ?? 6);
        break;
      case 'number_reveal':
        this.playRevealImpact(Boolean(meta.isGrand));
        break;
      case 'winner_fanfare':
        this.playCelebrationChime(false);
        break;
      case 'grand_winner_fanfare':
        this.playCelebrationChime(true);
        break;
      case 'confetti_pop':
        this.playConfettiPop();
        break;
      default:
        break;
    }
  }
}

export const soundEngine = new SoundEngine();
