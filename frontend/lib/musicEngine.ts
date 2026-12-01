export interface FocusTrack {
  id: string;
  title: string;
  artist: string;
  album: string;
  preset: "lofi" | "rain" | "gamma" | "brown" | "tape";
  bpm: number;
  durationLabel: string;
  accentHex: string;
  youtubeUrl: string;
  youtubeEmbedId?: string;
}

export const FOCUS_TRACKS: FocusTrack[] = [
  {
    id: "nothing-tape",
    title: "Glyph Drift 01",
    artist: "Nothing Audio Lab",
    album: "OS 3.x Focus Tapes",
    preset: "lofi",
    bpm: 74,
    durationLabel: "∞ LOOP",
    accentHex: "#D71921",
    youtubeUrl: "https://music.youtube.com/search?q=lofi+beats+to+study+to",
    youtubeEmbedId: "jfKfPfyJRdk",
  },
  {
    id: "limusic-rain",
    title: "Monochrome Rain",
    artist: "Limusic Ambient",
    album: "Midnight Library",
    preset: "rain",
    bpm: 60,
    durationLabel: "∞ LOOP",
    accentHex: "#60A5FA",
    youtubeUrl: "https://music.youtube.com/search?q=rain+ambient+study",
    youtubeEmbedId: "mPZkdNFkNps",
  },
  {
    id: "gamma-40hz",
    title: "40Hz Deep Lock",
    artist: "Binaural Core",
    album: "Neural Telemetry",
    preset: "gamma",
    bpm: 120,
    durationLabel: "∞ LOOP",
    accentHex: "#34D399",
    youtubeUrl: "https://music.youtube.com/search?q=40hz+binaural+beats+focus",
    youtubeEmbedId: "WPni755-Krg",
  },
  {
    id: "brown-noise",
    title: "Sub-Zero Static",
    artist: "Chamber Acoustics",
    album: "Pure Masking",
    preset: "brown",
    bpm: 0,
    durationLabel: "∞ LOOP",
    accentHex: "#A78BFA",
    youtubeUrl: "https://music.youtube.com/search?q=brown+noise+study",
    youtubeEmbedId: "RqzGzwTY-6w",
  },
  {
    id: "analog-cassette",
    title: "Cassette Warmth",
    artist: "Tokyo Drake 516",
    album: "Synthesized Study",
    preset: "tape",
    bpm: 82,
    durationLabel: "∞ LOOP",
    accentHex: "#F59E0B",
    youtubeUrl: "https://music.youtube.com/search?q=synthwave+chill+coding",
    youtubeEmbedId: "4xDzrJKXOOY",
  },
];

export class FocusAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private activeNodes: AudioNode[] = [];
  private chordInterval: number | null = null;
  private volume = 0.55;
  private playing = false;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 64;
      this.analyser.smoothingTimeConstant = 0.82;

      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public setVolume(val: number): void {
    this.volume = Math.max(0, Math.min(1, val));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05);
    }
  }

  public stop(): void {
    this.playing = false;
    if (this.chordInterval !== null) {
      window.clearInterval(this.chordInterval);
      this.chordInterval = null;
    }
    for (const node of this.activeNodes) {
      try {
        if ("stop" in node && typeof (node as AudioScheduledSourceNode).stop === "function") {
          (node as AudioScheduledSourceNode).stop();
        }
        node.disconnect();
      } catch {
        // ignore cleanup errors
      }
    }
    this.activeNodes = [];
  }

  public start(preset: FocusTrack["preset"]): void {
    this.stop();
    const ctx = this.ensureContext();
    if (!this.masterGain) return;
    this.playing = true;

    if (preset === "brown" || preset === "rain") {
      const bufferSize = ctx.sampleRate * 3;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      let lastOut = 0.0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        output[i] = (lastOut + 0.02 * white) / 1.02;
        lastOut = output[i];
        output[i] *= preset === "brown" ? 2.4 : 1.6;
      }

      const source = ctx.createBufferSource();
      source.buffer = noiseBuffer;
      source.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = preset === "brown" ? "lowpass" : "bandpass";
      filter.frequency.value = preset === "brown" ? 320 : 950;
      filter.Q.value = preset === "brown" ? 0.7 : 0.45;

      const gain = ctx.createGain();
      gain.gain.value = 0.45;

      source.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);
      source.start();
      this.activeNodes.push(source, filter, gain);

      if (preset === "rain") {
        // Subtle warm pad underneath rain
        this.startPadLoop(ctx, [220, 261.63, 329.63], 0.06, 4800);
      }
      return;
    }

    if (preset === "gamma") {
      // Gentle 200Hz / 240Hz carrier + 40Hz binaural differential
      const leftOsc = ctx.createOscillator();
      const rightOsc = ctx.createOscillator();
      leftOsc.type = "sine";
      rightOsc.type = "sine";
      leftOsc.frequency.value = 200;
      rightOsc.frequency.value = 240;

      const leftPan = ctx.createStereoPanner();
      const rightPan = ctx.createStereoPanner();
      leftPan.pan.value = -0.7;
      rightPan.pan.value = 0.7;

      const g = ctx.createGain();
      g.gain.value = 0.14;

      leftOsc.connect(leftPan).connect(g);
      rightOsc.connect(rightPan).connect(g);
      g.connect(this.masterGain);

      leftOsc.start();
      rightOsc.start();
      this.activeNodes.push(leftOsc, rightOsc, leftPan, rightPan, g);
      return;
    }

    // lofi or tape warm synth progression
    const chords =
      preset === "lofi"
        ? [
            [174.61, 220.0, 261.63, 329.63], // Fmaj7
            [164.81, 196.0, 246.94, 293.66], // Em7
            [146.83, 174.61, 220.0, 261.63], // Dm7
            [130.81, 164.81, 196.0, 246.94], // Cmaj7
          ]
        : [
            [196.0, 246.94, 293.66, 369.99], // Gmaj7
            [164.81, 196.0, 246.94, 293.66], // Em7
            [130.81, 164.81, 196.0, 246.94], // Cmaj7
            [146.83, 185.0, 220.0, 261.63],  // D7sus
          ];

    let step = 0;
    const playChord = () => {
      if (!this.playing || !this.masterGain) return;
      const freqs = chords[step % chords.length];
      step += 1;
      const now = ctx.currentTime;

      const chordFilter = ctx.createBiquadFilter();
      chordFilter.type = "lowpass";
      chordFilter.frequency.value = preset === "lofi" ? 720 : 920;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(0.08, now + 0.9);
      env.gain.exponentialRampToValueAtTime(0.001, now + 4.3);

      chordFilter.connect(env);
      env.connect(this.masterGain);

      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        osc.type = idx === 0 ? "triangle" : "sine";
        osc.frequency.value = f;
        osc.detune.value = (idx % 2 === 0 ? 1 : -1) * 4;
        osc.connect(chordFilter);
        osc.start(now);
        osc.stop(now + 4.4);
      });
    };

    playChord();
    this.chordInterval = window.setInterval(playChord, 4200);
  }

  private startPadLoop(ctx: AudioContext, freqs: number[], level: number, ms: number): void {
    const play = () => {
      if (!this.playing || !this.masterGain) return;
      const now = ctx.currentTime;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.001, now);
      env.gain.linearRampToValueAtTime(level, now + 1.1);
      env.gain.exponentialRampToValueAtTime(0.001, now + ms / 1000);
      env.connect(this.masterGain);

      freqs.forEach((f) => {
        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.value = f;
        osc.connect(env);
        osc.start(now);
        osc.stop(now + ms / 1000 + 0.05);
      });
    };
    play();
    this.chordInterval = window.setInterval(play, ms);
  }

  public getFrequencyBars(barCount = 16): number[] {
    if (!this.analyser || !this.playing) {
      return Array.from({ length: barCount }, () => 0.08);
    }
    const data = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(data);
    const bars: number[] = [];
    const step = Math.max(1, Math.floor(data.length / barCount));
    for (let i = 0; i < barCount; i++) {
      const val = data[Math.min(data.length - 1, i * step)] / 255;
      bars.push(Math.max(0.1, val));
    }
    return bars;
  }
}
