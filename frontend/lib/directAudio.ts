// Plays a song's audio stream straight from the local backend, for songs whose uploader
// blocks YouTube's embedded player. It speaks the same small interface the player code uses
// and reports state with the same YouTube codes (1 playing, 2 paused, 3 buffering, 0 ended).

import { api } from "./api";

export class DirectAudioPlayer {
  private audio: HTMLAudioElement;
  private loadToken = 0;

  constructor(
    private onState: (code: number) => void,
    private onError: (message: string) => void
  ) {
    this.audio = new Audio();
    this.audio.preload = "auto";
    this.audio.addEventListener("playing", () => this.onState(1));
    this.audio.addEventListener("pause", () => {
      if (!this.audio.ended && this.audio.src) this.onState(2);
    });
    this.audio.addEventListener("waiting", () => this.onState(3));
    this.audio.addEventListener("ended", () => this.onState(0));
    this.audio.addEventListener("error", () => {
      if (this.audio.src) this.onError("The song's audio stream stopped. Try playing it again.");
    });
  }

  get element(): HTMLAudioElement {
    return this.audio;
  }

  async load(videoId: string, volume0to100: number, rate: number): Promise<void> {
    const token = ++this.loadToken;
    this.onState(3);
    try {
      const prepared = await api.prepareMusicStream(videoId);
      if (token !== this.loadToken) return; // another song was picked meanwhile
      this.audio.src = api.absoluteUrl(prepared.url);
      this.audio.volume = Math.max(0, Math.min(1, volume0to100 / 100));
      this.audio.playbackRate = rate;
      await this.audio.play();
    } catch (err) {
      if (token !== this.loadToken) return;
      const detail = (err as { detail?: string })?.detail;
      this.onError(detail || "Couldn't play this song's audio.");
    }
  }

  stop(): void {
    this.loadToken++;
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
    return this.audio.currentTime || 0;
  }

  getDuration(): number {
    const d = this.audio.duration;
    return Number.isFinite(d) ? d : 0;
  }
}
