import { Injectable } from '@angular/core';
import { BehaviorSubject, Subject } from 'rxjs';
import { apiUrl } from '../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class AudioService {
  private audio = new Audio();
  private currentTimeSubject = new BehaviorSubject<number>(0);
  private durationSubject = new BehaviorSubject<number>(0);
  private isPlayingSubject = new BehaviorSubject<boolean>(false);
  private endedSubject = new Subject<void>();

  public currentTime$ = this.currentTimeSubject.asObservable();
  public duration$ = this.durationSubject.asObservable();
  public isPlaying$ = this.isPlayingSubject.asObservable();
  public ended$ = this.endedSubject.asObservable();
  private backSubject = new Subject<void>();
  public back$ = this.backSubject.asObservable();

  constructor() {
    this.audio.ontimeupdate = () => this.currentTimeSubject.next(this.audio.currentTime || 0);
    this.audio.onloadedmetadata = () =>
      this.durationSubject.next(isFinite(this.audio.duration) ? this.audio.duration : 0);
    this.audio.onplay = () => this.isPlayingSubject.next(true);
    this.audio.onpause = () => this.isPlayingSubject.next(false);
    this.audio.onended = () => this.endedSubject.next();
  }

  load(file: string) {
    this.audio.src = `${apiUrl}/${encodeURI(file)}`;
    this.currentTimeSubject.next(0);
    this.durationSubject.next(0);
    this.play();
  }

  play() {
    if (!this.audio.src) {
      return;
    }
    this.audio.play()?.catch((error) => {
      // Autoplay may be refused until a click: the play button then starts the music.
      console.warn('Playback did not start:', error);
      if (error.name === 'NotAllowedError') {
 // The browser wants a click on this page first: the next one, anywhere, starts the music.
 document.addEventListener('click', () => this.play(), { once: true });
      }
    });
  }

  stop() {
    this.audio.pause();
  }

  togglePlay() {
    if (this.audio.paused) {
      this.play();
    } else {
      this.audio.pause();
    }
  }

  seekBy(seconds: number) {
    if (!isFinite(this.audio.duration)) {
      return;
    }
    this.audio.currentTime = Math.max(0, Math.min(this.audio.duration, this.audio.currentTime + seconds));
  }

  changeVolume(delta: number) {
    this.audio.muted = false;
    this.audio.volume = Math.max(0, Math.min(1, this.audio.volume + delta));
  }

  toggleMute() {
    this.audio.muted = !this.audio.muted;
  }

  previousTrack() {
    this.audio.currentTime = 0;
    this.play();
  }

  goBack() {
    this.backSubject.next();
  }

  skipCurrent() {
    this.endedSubject.next();
  }

  seekTo(percent: number) {
    if (!isFinite(this.audio.duration) || this.audio.duration <= 0) {
      return;
    }
    this.audio.currentTime = (this.audio.duration * Math.max(0, Math.min(100, percent))) / 100;
  }
}
