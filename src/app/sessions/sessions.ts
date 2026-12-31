import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList, moveItemInArray } from '@angular/cdk/drag-drop';
import { ChangeDetectionStrategy, Component, OnDestroy, OnInit } from '@angular/core';
import { EMPTY, Subscription, catchError, map, of, switchMap, timer } from 'rxjs';
import { ApiCallService, DefaultSong, PartyState, QueuedSong } from '../api-call.service';

const SPOTIFY_PLAYLIST = /^(https:\/\/open\.spotify\.com\/(intl-\w+\/)?playlist\/|spotify:playlist:)\w+/i;
const YOUTUBE_PLAYLIST = /^https:\/\/(www\.|music\.)?youtube\.com\/playlist\?.*list=[\w-]+/i;
const SONG_LINK = /^((https?:\/\/)?(www\.|music\.)?(youtube\.com|youtu\.be|open\.spotify\.com)|spotify:)/i;

@Component({
  selector: 'app-sessions',
  imports: [CdkDropList, CdkDrag, CdkDragHandle],
  templateUrl: './sessions.html',
  styleUrl: './sessions.css',
  changeDetection: ChangeDetectionStrategy.Eager
})
export class Sessions implements OnInit, OnDestroy {
  current: QueuedSong | null = null;
  defaultPlaying: PartyState['default'] = null;
  queue: QueuedSong[] = [];
  history: QueuedSong[] = [];
  upcoming: DefaultSong[] = [];
  /** Song waiting for the search result that will take its place. */
  replacing: { title: string; id?: string; source?: string } | null = null;

  allowed = true;
  isPlaying = true;
  status = '';
  searchResults: any[] = [];
  isSearching = false;
  searched = false;
  /** Playlist link typed in the search bar, waiting for confirmation. */
  playlistLink = '';
  private searchTimeout: ReturnType<typeof setTimeout> | undefined;
  private searchId = 0;
  /** The list must not be redrawn while a finger is dragging a song. */
  dragging = false;
  private stateSubscription: Subscription | null = null;

  constructor(private apiCall: ApiCallService) {}

  ngOnInit() {
    this.apiCall.key = new URLSearchParams(window.location.search).get('k') ?? '';
    this.stateSubscription = timer(0, 3000)
      .pipe(switchMap(() => this.apiCall.getState().pipe(catchError((error) => {
        if (error.status === 403) {
   this.allowed = false;
        }
        return EMPTY;
      }))))
      .subscribe((state) => this.show(state));
  }

  ngOnDestroy() {
    this.stateSubscription?.unsubscribe();
    clearTimeout(this.searchTimeout);
  }

  onSearch(value: string) {
    const query = value.trim();
    clearTimeout(this.searchTimeout);
    const id = ++this.searchId;
    this.searchResults = [];
    this.searched = false;
    this.isSearching = false;
    this.status = '';
    this.playlistLink = SPOTIFY_PLAYLIST.test(query) || YOUTUBE_PLAYLIST.test(query) ? query : '';

    if (this.playlistLink || query.length < 2) {
      return;
    }

    if (SONG_LINK.test(query)) {
      this.searchResults = [{ title: 'Add this link', artist: query, value: query }];
      return;
    }

    this.isSearching = true;
    this.searchTimeout = setTimeout(() => this.search(query, id), 500);
  }

  selectSong(song: any) {
    const link: string = song.value || song.url || '';
    this.searchResults = [];
    if (this.replacing) {
      this.replace(song, link);
      return;
    }
    this.status = 'Adding to the queue...';

    const youtubeUrl$ = /youtube\.com|youtu\.be/i.test(link)
      ? of(link)
      : this.apiCall.spo2ytburl(link).pipe(map((response) => response.results[0].url));

    youtubeUrl$.pipe(switchMap((url) => this.apiCall.addSong(url))).subscribe({
      next: (response) => {
 const added = JSON.parse(response[0] ?? '{}').status === 'success';
 this.status = added ? 'Added to the queue!' : 'This song could not be added.';
      },
      error: () => (this.status = 'This song could not be added.')
    });
  }

  private replace(song: any, link: string) {
    const target = this.replacing!;
    this.replacing = null;
    const name = song.name ? `${song.name} - ${song.artist}` : song.title === 'Add this link' ? '' : song.title;
    const replacement = {
      url: /^(https?:|spotify:)/i.test(link) ? link.replace(/^spotify:track:/i, 'https://open.spotify.com/track/').replace(/^http:/i, 'https:') : `https://${link}`,
      title: name ?? '',
      thumbnail: song.album_image || song.thumbnail || ''
    };
    const request = target.id
      ? this.apiCall.replaceSong(target.id, replacement)
      : this.apiCall.replaceDefault(target.source!, replacement);
    this.status = 'Replacing...';
    request.subscribe({
      next: (state) => {
        this.show(state);
        this.status = 'Song replaced!';
      },
      error: () => (this.status = 'This song could not be replaced.')
    });
  }

  dropUpcoming(event: CdkDragDrop<DefaultSong[]>) {
    this.dragging = false;
    this.moveUpcoming(event.previousIndex, event.currentIndex);
  }

  moveUpcoming(from: number, to: number) {
    const song = this.upcoming[from];
    if (!song || from === to || to < 0 || to >= this.upcoming.length) {
      return;
    }
    moveItemInArray(this.upcoming, from, to);
    this.apiCall.moveDefault(song.source, to).subscribe({
      next: (state) => this.show(state),
      error: () => (this.status = 'The playlist could not be changed.')
    });
  }

  replaceQueue() {
    const url = this.playlistLink;
    this.playlistLink = '';
    this.status = 'Loading the playlist...';
    this.apiCall.loadPlaylist(url).subscribe({
      next: (state) => {
        this.show(state);
 this.status = `Queue replaced with ${state.queue.length} songs.`;
      },
      error: () => (this.status = 'This playlist could not be read.')
    });
  }

  remove(song: QueuedSong) {
    this.apiCall.removeSong(song.id).subscribe((state) => this.show(state));
  }

  drop(event: CdkDragDrop<QueuedSong[]>) {
    this.dragging = false;
    const song = this.queue[event.previousIndex];
    if (!song || event.previousIndex === event.currentIndex) {
      return;
    }
    moveItemInArray(this.queue, event.previousIndex, event.currentIndex);
    this.apiCall.reorder(song.id, event.currentIndex).subscribe((state) => this.show(state));
  }

  playNow(song: QueuedSong) {
    this.apiCall.playNow(song.id).subscribe((state) => this.show(state));
  }

  togglePlay() {
    const command = this.isPlaying ? 'pause' : 'play';
    this.isPlaying = !this.isPlaying;
    this.control(command);
  }

  control(command: 'play' | 'pause' | 'skip' | 'previous') {
    this.apiCall.control(command, this.current?.id ?? '').subscribe((state) => this.show(state));
  }

  private search(query: string, id: number) {
    this.apiCall.searchSongs(query).subscribe({
      next: (response) => {
        if (id !== this.searchId) {
   return;
        }
        try {
          const found = JSON.parse(response[0]);
          this.searchResults = Array.isArray(found) ? found : [];
 } catch {
   this.searchResults = [];
 }
        this.searched = true;
 this.isSearching = false;
      },
      error: () => {
        if (id === this.searchId) {
   this.searched = true;
          this.isSearching = false;
        }
      }
    });
  }

  private show(state: PartyState) {
    this.current = state.current;
    this.isPlaying = state.player?.playing ?? true;
    this.defaultPlaying = state.default;
    if (!this.dragging) {
      this.queue = state.queue;
    }
    this.history = state.history;
    if (!this.dragging) {
      this.upcoming = state.upcoming ?? [];
    }
  }
}
