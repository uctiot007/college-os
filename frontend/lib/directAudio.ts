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
  private started = false;
  private retried = false;
  private retry: (() => void) | null = null;

  constructor(
    private onState: (code: number) => void,
    private onError: (message: string) => void
  ) {
    this.audio = new Audio();
    this.audio.preload = "auto";
    // Events from the silent placeholder, or from a song that was already replaced, are ignored.
    const live = () => this.realSrc !== "" && this.audio.currentSrc === this.realSrc;
    this.audio.addEventListener("playing", () => {
      if (!live()) return;
      this.started = true;
      this.onState(1);
    });
    this.audio.addEventListener("pause", () => {
      if (live() && !this.audio.ended) this.onState(2);
    });
    this.audio.addEventListener("waiting", () => live() && this.onState(3));
    this.audio.addEventListener("ended", () => live() && this.onState(0));
    this.audio.addEventListener("error", () => {
      if (!live()) return;
      // The player couldn't open this format: ask once for a different one.
      if (!this.started && this.retry) return this.retry();
      this.onError("The song's audio stream stopped. Try playing it again.");
    });
  }

  async load(videoId: string, volume0to100: number, rate: number, startSeconds = 0, alt = false): Promise<void> {
    const token = ++this.loadToken;
    this.started = false;
    if (!alt) this.retried = false;
    this.retry =
      alt || this.retried
        ? null
        : () => {
            this.retried = true;
            this.retry = null;
            void this.load(videoId, volume0to100, rate, startSeconds, true);
          };
    // Stop whatever was playing right now, not when the next song is ready.
    this.realSrc = "";
    this.audio.pause();
    this.audio.src = silence();
    void this.audio.play().catch(() => {});
    this.onState(3);
    try {
      const prepared = await api.prepareMusicStream(videoId, alt);
      if (token !== this.loadToken) return; // another song was picked meanwhile
      const src = api.absoluteUrl(prepared.url);
      this.audio.src = src;
      this.realSrc = this.audio.src;
      this.audio.volume = Math.max(0, Math.min(1, volume0to100 / 100));
      this.audio.playbackRate = rate;
      if (startSeconds > 0) this.audio.currentTime = startSeconds;
      // A stream that never starts gets the backup too.
      const stuckToken = token;
      window.setTimeout(() => {
        if (stuckToken === this.loadToken && !this.started && this.retry) this.retry();
      }, 12000);
      await this.audio.play();
    } catch (err) {
      if (token !== this.loadToken) return;
      const e = err as { detail?: string; name?: string };
      if (e?.name === "NotAllowedError") {
        this.onError("The app blocked autoplay. Press play to start the song.");
        return;
      }
      if (e?.name === "AbortError") return; // replaced by a newer load
      // Whatever went wrong with the stream (no plain file, a format this player can't open,
      // YouTube refusing the stream), the backup downloads the whole song in any format.
      if (this.retry) return this.retry();
      const code = this.audio.error?.code;
      this.onError(
        e?.detail ||
          (code === 4
            ? "This song's audio format can't be played here."
            : `Couldn't play this song's audio${e?.name ? ` (${e.name})` : ""}.`)
      );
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
