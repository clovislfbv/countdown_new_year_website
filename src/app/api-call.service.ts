import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { apiUrl } from '../environments/environment';

export interface QueuedSong {
  id: string;
  title: string;
  thumbnail: string;
  /** Empty until a playlist song has been downloaded. */
  file: string;
  failed?: boolean;
  /** Name of the playlist the song comes from. */
  playlist?: string;
}

export interface Track {
  playlist?: string;
  title: string;
  thumbnail: string;
  file: string;
}

export interface DefaultSong {
  title: string;
  source: string;
}

export interface Replacement {
  url: string;
  title: string;
  thumbnail: string;
}

export interface PartyState {
  current: QueuedSong | null;
  queue: QueuedSong[];
  history: QueuedSong[];
  /** Default playlist titles that play once the queue is empty. */
  upcoming?: DefaultSong[];
  /** Changes each time a phone edits the default playlist. */
  defaultVersion?: number;
  player?: { playing: boolean };
  command?: { seq: number; name: 'play' | 'pause' | 'restart' | 'skip' | 'previous' };
  default?: { playlist: string; title: string; thumbnail: string } | null;
}

export interface LiveStream {
  channel: string;
  video: string;
  title: string;
  /** The title is about New Year. */
  newYear: boolean;
}

export interface HostSession {
  token: string;
  publicUrl: string;
}

export interface Spo2ytbResponse {
  results: { url: string }[];
}

@Injectable({
  providedIn: 'root'
})
export class ApiCallService {
  private url = `${apiUrl}/helper.php`;
  /** Host key on the host screen, QR code token on a phone. */
  key = '';

  constructor(private http: HttpClient) {}

  private post<T>(action: string, fields: Record<string, string> = {}): Observable<T> {
    const formData = new FormData();
    for (const [name, value] of Object.entries({ action, key: this.key, ...fields })) {
      formData.append(name, value);
    }
    return this.http.post<T>(this.url, formData);
  }

  hostSession() {
    return this.post<HostSession>('host_session');
  }

  getDefaultTrack(index: number) {
    return this.post<Track>('default_track', { index: String(index) });
  }

  resolveSong(id: string) {
    return this.post<PartyState>('resolve_song', { id });
  }

  loadPlaylist(url: string) {
    return this.post<PartyState>('load_playlist', { url });
  }

  /** Downloads the song and appends it to the queue. */
  addSong(url: string) {
    return this.post<string[]>('get_song', { url });
  }

  searchSongs(query: string) {
    return this.post<string[]>('search_songs', { query });
  }

  spo2ytburl(spo_url: string) {
    return this.post<Spo2ytbResponse>('spo2ytb', { spo_url });
  }

  /** What these YouTube channels are streaming right now; those not live are left out. */
  lives(channels: string[]) {
    return this.post<{ lives: LiveStream[] }>('live', { channels: channels.join(',') });
  }

  /** Exact time from a time server, null when it cannot be reached. */
  time() {
    return this.post<{ now: number | null }>('time');
  }

  getState() {
    return this.post<PartyState>('get_queue');
  }

  /** Ends the current song ('' while the default music plays). */
  advance(id: string) {
    return this.post<PartyState>('advance', { id });
  }

  playNow(id: string) {
    return this.post<PartyState>('play_now', { id });
  }

  removeSong(id: string) {
    return this.post<PartyState>('remove_song', { id });
  }

  reorder(id: string, index: number) {
    return this.post<PartyState>('reorder', { id, index: String(index) });
  }

  reportPlayer(playing: boolean, title: string, thumbnail: string) {
    return this.post<PartyState>('report_player', { playing: playing ? '1' : '0', title, thumbnail });
  }

  replaceSong(id: string, song: Replacement) {
    return this.post<PartyState>('replace_song', { id, ...song });
  }

  replaceDefault(source: string, song: Replacement) {
    return this.post<PartyState>('default_replace', { source, ...song });
  }

  moveDefault(source: string, index: number) {
    return this.post<PartyState>('default_move', { source, index: String(index) });
  }

  control(command: 'play' | 'pause' | 'restart' | 'skip' | 'previous', id: string) {
    return this.post<PartyState>('control', { command, id });
  }
}
