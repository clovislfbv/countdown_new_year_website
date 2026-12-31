import { ChangeDetectionStrategy, Component, OnDestroy, OnInit } from '@angular/core';
import { QRCodeComponent } from 'angularx-qrcode';
import { EMPTY, Subscription, catchError, switchMap, timer } from 'rxjs';
import { Songbar } from '../songbar/songbar';
import { Countdown } from '../countdown/countdown';
import { Live } from '../live/live';
import { Fireworks } from '../fireworks/fireworks';
import { setCorrection } from '../clock';
import { ApiCallService, PartyState, QueuedSong, Track } from '../api-call.service';
import { AudioService } from '../audio-service';
import { SongSelectionService } from '../song-selection.service';

const HOST_KEY_STORAGE = 'hostKey';

@Component({
  host: { '(document:keydown)': 'onKey($event)' },
  selector: 'app-home',
  imports: [Songbar, Countdown, Live, Fireworks, QRCodeComponent],
  templateUrl: './home.html',
  styleUrl: './home.css',
  changeDetection: ChangeDetectionStrategy.Eager
})
export class Home implements OnInit, OnDestroy {
  qrUrl = '';
  denied = false;
  /** First titles to come, guest songs before the default playlist. */
  upNext: string[] = [];
  queued = 0;
  /** Next song of the default playlist, downloaded ahead of time. */
  private defaultSong: Track | null = null;
  private defaultIndex = 0;
  private defaultLoad?: Subscription;
  private defaultVersion: number | null = null;
  /** Default songs already started, and those to play again after going back. */
  private playedDefaults: Track[] = [];
  private rewoundDefaults: Track[] = [];
  private isPlaying = false;
  private nowPlaying: Track | null = null;
  private waitingForDefault = true;
  private resolving = new Set<string>();
  /** Id of the queued song whose audio has been started. */
  private startedId: string | null = null;
  /** Id of the queued song being played, null for the default song. */
  private currentId: string | null = null;
  private finished = new Set<string>();
  private defaultFailed = false;
  private subscriptions = new Subscription();
  /** Last remote command seen, null before the first answer. */
  private commandSeq: number | null = null;

  constructor(
    private api: ApiCallService,
    private audio: AudioService,
    private selection: SongSelectionService
  ) {}

  ngOnInit() {
    const fromUrl = new URLSearchParams(window.location.search).get('host');
    if (fromUrl) {
      localStorage.setItem(HOST_KEY_STORAGE, fromUrl);
      // Keep the key out of the address bar of a shared screen.
      window.history.replaceState(null, '', window.location.pathname);
    }
    this.api.key = localStorage.getItem(HOST_KEY_STORAGE) ?? '';

    this.subscriptions.add(this.audio.ended$.subscribe(() => this.next()));
    this.subscriptions.add(this.audio.back$.subscribe(() => this.previous()));

    this.subscriptions.add(
      this.api.hostSession().subscribe({
        next: (session) => {
   this.qrUrl = `${session.publicUrl || window.location.origin}/join?k=${session.token}`;
   this.loadDefaultTrack();
   this.watchQueue();
   this.syncClock();
   this.subscriptions.add(
     this.audio.isPlaying$.subscribe((playing) => {
       this.isPlaying = playing;
       this.report();
     })
   );
        },
 error: () => (this.denied = true)
      })
    );
  }

ngOnDestroy() {
    this.subscriptions.unsubscribe();
    this.audio.stop();
  }

  onKey(event: KeyboardEvent) {
    const target = event.target as HTMLElement | null;
    if (this.denied || event.ctrlKey || event.metaKey || event.altKey || target?.closest?.('input, textarea, select')) {
      return;
    }
    const actions: Record<string, () => void> = {
      ' ': () => this.audio.togglePlay(),
      k: () => this.audio.togglePlay(),
      n: () => this.audio.skipCurrent(),
      p: () => this.audio.goBack(),
      r: () => this.audio.previousTrack(),
      m: () => this.audio.toggleMute(),
      f: () => this.toggleFullscreen(),
      arrowleft: () => this.audio.seekBy(-10),
      arrowright: () => this.audio.seekBy(10),
      arrowup: () => this.audio.changeVolume(0.1),
      arrowdown: () => this.audio.changeVolume(-0.1),
    };
    const key = event.key.toLowerCase();
    const action = actions[key];
    if (!action) {
      return;
    }
    event.preventDefault();
    // Holding a key must not skip several songs.
    if (event.repeat && !key.startsWith('arrow')) {
      return;
    }
    // A button clicked earlier must not also react to the space bar.
    (document.activeElement as HTMLElement | null)?.blur();
    action();
  }

  private toggleFullscreen() {
    if (document.fullscreenElement) {
      document.exitFullscreen();
    } else {
      document.documentElement.requestFullscreen?.();
    }
  }

  private loadDefaultTrack(attempt = 1) {
    this.defaultLoad = (
      this.api.getDefaultTrack(this.defaultIndex++).subscribe({
        next: (track) => {
   this.defaultSong = track;
   this.defaultFailed = false;
   if (this.waitingForDefault && this.currentId === null) {
     this.playDefault();
   }
        },
 error: (error) => {
   console.error('Error loading a default track:', error);
   if (attempt < 3) {
     this.loadDefaultTrack(attempt + 1);
          } else {
     this.defaultFailed = true;
     // The server may only be restarting: never give up on the music.
     this.defaultLoad = timer(10000).subscribe(() => this.loadDefaultTrack());
     this.subscriptions.add(this.defaultLoad);
   }
        }
      })
    );
    this.subscriptions.add(this.defaultLoad);
  }

  private resolve(song: QueuedSong) {
    if (song.file || song.failed || this.resolving.has(song.id)) {
      return;
    }
    this.resolving.add(song.id);
    this.subscriptions.add(
      this.api.resolveSong(song.id).subscribe({
        next: (state) => {
   this.resolving.delete(song.id);
   this.sync(state);
        },
 error: () => this.resolving.delete(song.id)
      })
    );
  }

  /** Corrects the computer's clock at start, then every minute. */
  private syncClock() {
    this.subscriptions.add(
      timer(0, 60000)
 .pipe(switchMap(() => this.api.time().pipe(catchError(() => EMPTY))))
        .subscribe(({ now }) => {
   if (now !== null) {
     setCorrection(now - Date.now());
   }
        })
    );
  }

  private watchQueue() {
    this.subscriptions.add(
      timer(0, 2000)
 .pipe(switchMap(() => this.api.getState().pipe(catchError(() => EMPTY))))
        .subscribe((state) => this.sync(state))
    );
  }

  private sync({ current, queue, upcoming, command, defaultVersion = 0 }: PartyState) {
    // A poll sent before the last song change can still name a finished song.
    if (current && this.finished.has(current.id)) {
      return;
    }
    this.upNext = [...queue.map((song) => song.title), ...(upcoming ?? []).map((song) => song.title)].slice(0, 4);
    this.queued = queue.length;
    const id = current?.id ?? null;

    if (id !== this.currentId) {
      this.currentId = id;
      this.startedId = null;
      this.waitingForDefault = false;
      if (!current) {
        this.playDefault();
      } else if (!current.file) {
        this.audio.stop();
 this.show(current.title, 'Downloading...', current.thumbnail);
      }
    }

    if (current?.failed) {
      this.next();
    } else if (current?.file && this.startedId !== current.id) {
      this.startedId = current.id;
      this.play(current, current.playlist ?? 'Requested by a guest');
    } else if (current) {
      this.resolve(current);
    } else if (queue.length && this.defaultFailed) {
      // No default music to wait for.
      this.next();
    }
    if (queue.length) {
      this.resolve(queue[0]);
    }
    this.obey(command);
    this.refreshDefault(defaultVersion);
  }

  /** A phone edited the default playlist: the song downloaded ahead may be outdated. */
  private refreshDefault(version: number) {
    const changed = this.defaultVersion !== null && version > this.defaultVersion;
    this.defaultVersion = Math.max(version, this.defaultVersion ?? 0);
    if (changed && this.defaultIndex > 0) {
      this.defaultLoad?.unsubscribe();
      this.defaultSong = null;
      this.defaultIndex--;
      this.loadDefaultTrack();
    }
  }

  private obey(command: PartyState['command']) {
    const seq = command?.seq ?? 0;
    // Commands sent before this screen was opened are ignored.
    const isNew = this.commandSeq !== null && seq > this.commandSeq;
    this.commandSeq = Math.max(seq, this.commandSeq ?? 0);
    if (!isNew) {
      return;
    }
    if (command!.name === 'play') {
      this.audio.play();
    } else if (command!.name === 'pause') {
      this.audio.stop();
    } else if (command!.name === 'restart') {
      this.audio.previousTrack();
    } else if (command!.name === 'previous') {
      if (this.currentId === null) {
 this.playPreviousDefault();
      } else {
        this.audio.previousTrack();
      }
    } else if (this.currentId === null) {
      // Skip the default music.
      this.playDefault();
    }
  }

  private next() {
    const id = this.currentId;
    if (id !== null) {
      this.finished.add(id);
    }
    this.subscriptions.add(
      this.api.advance(id ?? '').subscribe((state) => {
        this.sync(state);
        // Nothing was waiting: start the default music over.
        if (id === null && !state.current) {
          this.playDefault();
        }
      })
    );
  }

  private previous() {
    if (this.currentId === null) {
      this.playPreviousDefault();
      return;
    }
    this.subscriptions.add(
      this.api.control('previous', this.currentId).subscribe((state) => this.sync(state))
    );
  }

  private playPreviousDefault() {
    if (this.playedDefaults.length < 2) {
      this.audio.previousTrack();
      return;
    }
    this.rewoundDefaults.push(this.playedDefaults.pop()!);
    const song = this.playedDefaults[this.playedDefaults.length - 1];
    this.play(song, song.playlist ?? 'Default playlist');
  }

  private report() {
    if (!this.nowPlaying) {
      return;
    }
    const { title, thumbnail } = this.nowPlaying;
    this.subscriptions.add(
      this.api.reportPlayer(this.isPlaying, title, thumbnail).pipe(catchError(() => EMPTY)).subscribe()
    );
  }

  private playDefault() {
    const again = this.rewoundDefaults.pop();
    if (again) {
      this.playedDefaults.push(again);
      this.play(again, again.playlist ?? 'Default playlist');
      return;
    }
    const song = this.defaultSong;
    if (!song) {
      this.waitingForDefault = true;
      this.audio.stop();
      return;
    }
    this.defaultSong = null;
    this.waitingForDefault = false;
    this.playedDefaults.push(song);
    this.play(song, song.playlist ?? 'Default playlist');
    this.loadDefaultTrack();
  }

  private play(song: Track, origin: string) {
    this.show(song.title, origin, song.thumbnail);
    this.audio.load(song.file);
    this.nowPlaying = song;
    this.report();
  }

  private show(title: string, artist: string, thumbnail: string) {
    this.selection.setSelectedSong({ title, artist, url: '', thumbnail });
  }
}
