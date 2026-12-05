// Plays a song's audio stream straight from the local backend (the way Noir does).
// It speaks the same small interface the player code uses and reports state with the same
// YouTube codes (1 playing, 2 paused, 3 buffering, 0 ended).

import { api } from "./api";

// A short silent clip. Playing it inside the click that picked a song stops the old song at once
// and unlocks the element, so WebKit (the Mac app) lets the real song start after the fetch.
// It's a blob: URL because the app's content policy allows blob: media but not data:.
let silenceUrl = "";
function silence(): string {
  if (silenceUrl) return silenceUrl;
  const rate = 8000;
  const samples = rate / 10;
  const buf = new ArrayBuffer(44 + samples);
  const v = new DataView(buf);
  const text = (o: number, t: string) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  text(0, "RIFF"); v.setUint32(4, 36 + samples, true); text(8, "WAVE");
  text(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
  text(36, "data"); v.setUint32(40, samples, true);
  new Uint8Array(buf, 44).fill(128);
  silenceUrl = URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
  return silenceUrl;
}

export class DirectAudioPlayer {
  private audio: HTMLAudioElement;
  private loadToken = 0;
  private realSrc = "";

  constructor(
    private onState: (code: number) => void,
    private onError: (message: string) => void
  ) {
    this.audio = new Audio();
    this.audio.preload = "auto";
    // Events from the silent placeholder, or from a song that was already replaced, are ignored.
    const live = () => this.realSrc !== "" && this.audio.currentSrc === this.realSrc;
    this.audio.addEventListener("playing", () => live() && this.onState(1));
    this.audio.addEventListener("pause", () => {
      if (live() && !this.audio.ended) this.onState(2);
    });
    this.audio.addEventListener("waiting", () => live() && this.onState(3));
    this.audio.addEventListener("ended", () => live() && this.onState(0));
    this.audio.addEventListener("error", () => {
      if (live()) this.onError("The song's audio stream stopped. Try playing it again.");
    });
  }

  async load(videoId: string, volume0to100: number, rate: number, startSeconds = 0): Promise<void> {
    const token = ++this.loadToken;
    // Stop whatever was playing right now, not when the next song is ready.
    this.realSrc = "";
    this.audio.pause();
    this.audio.src = silence();
    void this.audio.play().catch(() => {});
    this.onState(3);
    try {
      const prepared = await api.prepareMusicStream(videoId);
      if (token !== this.loadToken) return; // another song was picked meanwhile
      const src = api.absoluteUrl(prepared.url);
      this.audio.src = src;
      this.realSrc = this.audio.src;
      this.audio.volume = Math.max(0, Math.min(1, volume0to100 / 100));
      this.audio.playbackRate = rate;
      if (startSeconds > 0) this.audio.currentTime = startSeconds;
      await this.audio.play();
    } catch (err) {
      if (token !== this.loadToken) return;
      const e = err as { detail?: string; name?: string };
      if (e?.name === "NotAllowedError") {
        this.onError("The app blocked autoplay. Press play to start the song.");
        return;
      }
      if (e?.name === "AbortError") return; // replaced by a newer load
      this.onError(e?.detail || "Couldn't play this song's audio.");
    }
  }

  stop(): void {
    this.loadToken++;
    this.realSrc = "";
    this.audio.pause();
    this.audio.removeAttribute("src");
    this.audio.load();
  }

  play(): void {
    void this.audio.play().catch(() => {});
  }

  pause(): void {
    this.audio.pause();
  }

  seekTo(seconds: number): void {
    if (Number.isFinite(seconds)) this.audio.currentTime = Math.max(0, seconds);
  }

  setVolume(volume0to100: number): void {
    this.audio.volume = Math.max(0, Math.min(1, volume0to100 / 100));
  }

  setPlaybackRate(rate: number): void {
    this.audio.playbackRate = rate;
  }

  getCurrentTime(): number {
    return this.realSrc ? this.audio.currentTime || 0 : 0;
  }

  getDuration(): number {
    const d = this.audio.duration;
    return this.realSrc && Number.isFinite(d) ? d : 0;
  }
}
