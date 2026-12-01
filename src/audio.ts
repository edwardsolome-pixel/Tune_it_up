type ActiveVoice = {
  source: AudioBufferSourceNode;
  gain: GainNode;
  stopAt: number;
  baseHz: number;
};

const OPEN_STRINGS = ['E2', 'A2', 'D3', 'G3', 'B3', 'E4'] as const;
const ROOT_HZ: Record<string, number> = {
  E2: 82.41, A2: 110.0, D3: 146.83, G3: 196.0, B3: 246.94, E4: 329.63,
};
interface SampleEntry {
  buffer: AudioBuffer;
  root: number;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private cache = new Map<string, AudioBuffer>();
  private voices = new Map<string, ActiveVoice>();
  private samples = new Map<string, SampleEntry>();
  private samplesLoaded = false;
  private samplesLoading = false;
  private volume = 0.7;
  private muted = false;

  /** Decode samples ahead of the first pluck so it is not a KS placeholder. */
  preload(): void {
    const ctx = this.ensureContext();
    void this.loadSamples(ctx);
  }

  async unlock(): Promise<void> {
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') await ctx.resume();
    void this.loadSamples(ctx);
  }

  private async loadSamples(ctx: AudioContext): Promise<void> {
    if (this.samplesLoaded || this.samplesLoading) return;
    this.samplesLoading = true;
    await Promise.all(OPEN_STRINGS.map(async (name) => {
      try {
        const url = `${import.meta.env.BASE_URL}samples/acoustic/${name}.ogg`;
        const response = await fetch(url);
        if (!response.ok) return;
        const data = await response.arrayBuffer();
        const buffer = await ctx.decodeAudioData(data);
        this.samples.set(name, { buffer, root: ROOT_HZ[name] });
      } catch {
        /* sample unavailable; fall back to Karplus-Strong */
      }
    }));
    this.samplesLoading = false;
    this.samplesLoaded = true;
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const ctx = new AudioContext({ latencyHint: 'interactive' });
      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : this.volume;
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -14;
      limiter.knee.value = 18;
      limiter.ratio.value = 5;
      limiter.attack.value = 0.004;
      limiter.release.value = 0.2;
      master.connect(limiter);
      limiter.connect(ctx.destination);
      this.ctx = ctx;
      this.master = master;
    }
    return this.ctx;
  }

  setVolume(value: number): void {
    this.volume = Math.max(0, Math.min(1, value));
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.01);
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.01);
    }
  }

  async pluck(name: string, hz: number, gain = 1, when = 0): Promise<void> {
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') await ctx.resume();
    void this.loadSamples(ctx);
    // Always use the recorded string when available; playbackRate handles the
    // full tuning range continuously, so no synth/sample timbre switch.
    const sample = this.samples.get(name);
    const useSample = !!sample;
    const buffer = useSample ? sample!.buffer : this.getPluckBuffer(hz);
    const old = this.voices.get(name);
    if (old) {
      const now = ctx.currentTime;
      try {
        old.gain.gain.cancelScheduledValues(now);
        old.gain.gain.setTargetAtTime(0.0001, now, 0.008);
        old.source.stop(now + 0.04);
      } catch {
        /* already stopped */
      }
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = useSample ? hz / sample!.root : 1;
    const g = ctx.createGain();
    g.gain.value = gain;
    source.connect(g);
    g.connect(this.master!);
    const start = ctx.currentTime + Math.max(0, when);
    source.start(start);
    this.voices.set(name, {
      source, gain: g, stopAt: start + buffer.duration,
      baseHz: useSample ? sample!.root : hz,
    });
    source.onended = () => {
      const current = this.voices.get(name);
      if (current && current.source === source) this.voices.delete(name);
      try { g.disconnect(); } catch { /* noop */ }
    };
  }

  /**
   * Pitch-bend the currently ringing voice instead of re-plucking it.
   * Returns false when there is nothing to slide (caller should pluck).
   */
  slideString(name: string, hz: number): boolean {
    const ctx = this.ctx;
    const voice = this.voices.get(name);
    if (!ctx || !voice) return false;
    const now = ctx.currentTime;
    if (now >= voice.stopAt - 0.01) return false;
    const rate = hz / voice.baseHz;
    try {
      const param = voice.source.playbackRate;
      param.cancelScheduledValues(now);
      param.setValueAtTime(param.value, now);
      param.linearRampToValueAtTime(rate, now + 0.045);
      return true;
    } catch {
      return false;
    }
  }

  chord(notes: Array<{ name: string; hz: number }>): void {
    notes.forEach((n, i) => { void this.pluck(n.name, n.hz, 0.85, i * 0.055); });
  }

  async snap(): Promise<void> {
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') await ctx.resume();
    const buffer = this.getSfxBuffer('snap');
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const g = ctx.createGain();
    g.gain.value = 1.45;
    source.connect(g);
    g.connect(this.master!);
    // Short metallic slapback adds weight without smearing the transient.
    const delay = ctx.createDelay(0.2);
    delay.delayTime.value = 0.065;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.24;
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    g.connect(delay);
    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(wet);
    wet.connect(this.master!);
    source.start();
  }

  async tick(): Promise<void> {
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') await ctx.resume();
    const buffer = this.getSfxBuffer('tick');
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const g = ctx.createGain();
    g.gain.value = 0.35;
    source.connect(g); g.connect(this.master!);
    source.start();
  }

  async creak(): Promise<void> {
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') await ctx.resume();
    const buffer = this.getSfxBuffer('creak');
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const g = ctx.createGain();
    g.gain.value = 0.45;
    source.connect(g); g.connect(this.master!);
    source.start();
  }

  private getPluckBuffer(hz: number): AudioBuffer {
    const key = `plk:${hz.toFixed(2)}`;
    const existing = this.cache.get(key);
    if (existing) return existing;
    const buffer = this.makePluckBuffer(hz);
    this.cache.set(key, buffer);
    if (this.cache.size > 36) {
      const first = this.cache.keys().next().value;
      if (first) this.cache.delete(first);
    }
    return buffer;
  }

  private makePluckBuffer(hz: number): AudioBuffer {
    const ctx = this.ensureContext();
    const sr = ctx.sampleRate;
    const duration = 2.6;
    const n = Math.floor(sr * duration);
    const buffer = ctx.createBuffer(1, n, sr);
    const out = buffer.getChannelData(0);
    const delayLen = Math.max(2, Math.round(sr / Math.max(40, hz)));

    // Karplus-Strong delay line with a lossy low-pass feedback.
    const line = new Float32Array(delayLen);
    for (let i = 0; i < delayLen; i++) line[i] = Math.random() * 2 - 1;
    let idx = 0;
    let prev = 0;
    const feedback = 0.9968;
    const lp = 0.48;
    for (let i = 0; i < n; i++) {
      const cur = line[idx];
      const filtered = (cur * (1 - lp) + prev * lp) * feedback;
      prev = cur;
      line[idx] = filtered;
      out[i] = cur;
      idx++;
      if (idx >= delayLen) idx = 0;
    }

    // Normalize, then apply a pick attack and a gentle tail fade.
    let peak = 0;
    for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]));
    const scale = peak > 0 ? 0.72 / peak : 1;
    const attack = Math.floor(sr * 0.0035);
    const release = Math.floor(sr * 0.16);
    for (let i = 0; i < n; i++) {
      let env = 1;
      if (i < attack) env = i / attack;
      if (i > n - release) env = Math.max(0, (n - i) / release);
      out[i] *= scale * env;
    }
    return buffer;
  }

  private getSfxBuffer(kind: 'snap' | 'tick' | 'creak'): AudioBuffer {
    const key = `sfx:${kind}`;
    const existing = this.cache.get(key);
    if (existing) return existing;
    const buffer = this.makeSfxBuffer(kind);
    this.cache.set(key, buffer);
    return buffer;
  }

  private makeSfxBuffer(kind: 'snap' | 'tick' | 'creak'): AudioBuffer {
    const ctx = this.ensureContext();
    const sr = ctx.sampleRate;
    const duration = kind === 'tick' ? 0.035 : kind === 'creak' ? 0.24 : kind === 'snap' ? 0.5 : 0.3;
    const n = Math.floor(sr * duration);
    const buffer = ctx.createBuffer(1, n, sr);
    const out = buffer.getChannelData(0);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      let s = 0;
      if (kind === 'snap') {
        const noise = Math.random() * 2 - 1;
        const crack = noise * Math.exp(-t * 150) * 0.9;
        const burst = noise * Math.exp(-t * 48) * 0.8;
        const metal = Math.sin(2 * Math.PI * 640 * t) * Math.exp(-t * 19) * 0.3
          + Math.sin(2 * Math.PI * 1490 * t) * Math.exp(-t * 26) * 0.22
          + Math.sin(2 * Math.PI * 2680 * t) * Math.exp(-t * 34) * 0.14;
        const thump = Math.sin(2 * Math.PI * (96 - 38 * t) * t) * Math.exp(-t * 13) * 0.5;
        const whip = Math.sin(2 * Math.PI * (1100 * Math.exp(-t * 6) + 160) * t) * Math.exp(-t * 11) * 0.12;
        s = crack + burst + metal + thump + whip;
      } else if (kind === 'tick') {
        s = (Math.random() * 2 - 1) * Math.exp(-t * 140) * 0.4
          + Math.sin(2 * Math.PI * 1350 * t) * Math.exp(-t * 90) * 0.2;
      } else {
        // Fine metallic wire creak: thin high inharmonic partials plus an
        // airy high-passed scrape, with a slight upward tension glide.
        const noise = Math.random() * 2 - 1;
        const hp = noise - lp;
        lp = lp * 0.9 + noise * 0.1;
        const glide = 1 + 0.08 * (t / duration);
        const attack = Math.min(1, t / 0.0015);
        const ring = Math.sin(2 * Math.PI * 1980 * glide * t) * Math.exp(-t * 24) * 0.32
          + Math.sin(2 * Math.PI * 2870 * glide * t) * Math.exp(-t * 31) * 0.22
          + Math.sin(2 * Math.PI * 4030 * glide * t) * Math.exp(-t * 40) * 0.15
          + Math.sin(2 * Math.PI * 5480 * glide * t) * Math.exp(-t * 55) * 0.08;
        const scrape = hp * Math.exp(-t * 45) * 0.22;
        s = (ring + scrape) * attack;
      }
      out[i] = s;
    }
    return buffer;
  }
}
