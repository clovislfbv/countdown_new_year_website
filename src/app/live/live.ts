import { ChangeDetectionStrategy, Component, OnDestroy, OnInit } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { Subscription } from 'rxjs';
import { ApiCallService, LiveStream } from '../api-call.service';
import { Phase, now, phaseAt } from '../clock';

interface Channel {
  handle: string;
  name: string;
  country: string;
}

const channel = (country: string, name: string, handle: string): Channel => ({ country, name, handle });

const FRENCH = [
  channel('🇫🇷 France', 'franceinfo', 'franceinfo'),
  channel('🇫🇷 France', 'BFMTV', 'BFMTV'),
  channel('🇫🇷 France', 'France 24', 'FRANCE24'),
  channel('🇫🇷 France', 'Euronews', 'euronewsfr'),
];

const WORLD = [
  channel('🇬🇧 Royaume-Uni', 'Sky News', 'SkyNews'),
  channel('🇺🇸 États-Unis', 'ABC News', 'ABCNews'),
  channel('🇺🇸 États-Unis', 'NBC News', 'NBCNews'),
  channel('🇯🇵 Japon', 'ANN News', 'ANNnewsCH'),
  channel('🇦🇺 Australie', 'ABC Australia', 'abcnewsaustralia'),
  channel('🇮🇳 Inde', 'NDTV', 'ndtv'),
  channel('🇩🇪 Allemagne', 'WELT', 'WELTVideoTV'),
  channel('🇪🇸 Espagne', 'RTVE Noticias', 'rtvenoticias'),
  channel('🇧🇷 Brésil', 'CNN Brasil', 'cnnbrasil'),
  channel('🇹🇷 Turquie', 'TRT Haber', 'trthaber'),
  channel('🇶🇦 Qatar', 'Al Jazeera English', 'AlJazeeraEnglish'),
  channel('🇰🇷 Corée du Sud', 'YTN', 'ytnnews24'),
  channel('🇳🇬 Nigeria', 'Channels TV', 'channelstelevision'),
  channel('🇦🇷 Argentine', 'Todo Noticias', 'todonoticias'),
  channel('🇨🇦 Canada', 'CBC News', 'CBCNews'),
  channel('🇮🇩 Indonésie', 'Kompas TV', 'KOMPASTV'),
  channel('🇸🇬 Singapour', 'CNA', 'channelnewsasia'),
  channel('🇺🇸 États-Unis', 'LiveNOW from FOX', 'LiveNOWFOX'),
  channel('🇩🇪 Allemagne', 'Euronews Deutsch', 'euronewsde'),
  channel('🇪🇸 Espagne', 'Euronews Español', 'euronewses'),
  channel('🇪🇸 Espagne', 'El País', 'elpais'),
  channel('🇧🇷 Brésil', 'Jovem Pan', 'jovempannews'),
  channel('🇧🇷 Brésil', 'Record News', 'recordnews'),
  channel('🇹🇷 Turquie', 'Habertürk', 'haberturktv'),
  channel('🇰🇷 Corée du Sud', 'SBS', 'SBSnews8'),
  channel('🇰🇷 Corée du Sud', 'MBC', 'MBCNEWS11'),
  channel('🇰🇷 Corée du Sud', 'JTBC', 'JTBC_news'),
  channel('🇰🇷 Corée du Sud', 'KBS', 'newskbs'),
  channel('🇳🇬 Nigeria', 'Arise News', 'arisenewschannel'),
  channel('🇳🇬 Nigeria', 'TVC News', 'TVCNewsNigeria'),
  channel('🇦🇷 Argentine', 'C5N', 'c5n'),
  channel('🇦🇷 Argentine', 'La Nación', 'lanacion'),
  channel('🇦🇷 Argentine', 'A24', 'A24com'),
  channel('🇨🇦 Canada', 'Global News', 'globalnews'),
  channel('🇮🇩 Indonésie', 'tvOne', 'tvOneNews'),
  channel('🇮🇩 Indonésie', 'Metro TV', 'metrotvnews'),
  channel('🇯🇵 Japon', 'NHK World', 'NHKWORLDJAPAN'),
  channel('🇶🇦 Qatar', 'Al Jazeera (arabe)', 'AlJazeera'),
  channel('🇹🇷 Turquie', 'TRT World', 'TRTWorld'),
  channel('🇹🇷 Turquie', 'CNN Türk', 'cnnturk'),
  channel('🇩🇪 Allemagne', 'DW News', 'DWNews'),
];

const ROTATION = 60_000;
const RETRY = 10_000;

@Component({
  selector: 'app-live',
  templateUrl: './live.html',
  styleUrl: './live.css',
  changeDetection: ChangeDetectionStrategy.Eager
})
export class Live implements OnInit, OnDestroy {
  current: Channel | null = null;
  url: SafeResourceUrl | null = null;
  private french: boolean | null = null;
  /** Channels already on screen, the latest last. */
  private shown: string[] = [];
  private nextChange = 0;
  private request?: Subscription;
  private timer?: ReturnType<typeof setInterval>;

  constructor(private api: ApiCallService, private sanitizer: DomSanitizer) {}

  ngOnInit() {
    this.tick();
    this.timer = setInterval(() => this.tick(), 1000);
  }

  ngOnDestroy() {
    clearInterval(this.timer);
    this.request?.unsubscribe();
  }

  private tick() {
    const phase: Phase = phaseAt(now());
    const french = phase !== 'world';
    if (french !== this.french || Date.now() >= this.nextChange) {
      this.french = french;
      this.change();
    }
  }

  private change() {
    const pool = this.french ? FRENCH : [...FRENCH, ...WORLD];
    this.request?.unsubscribe();
    // Replaced by the answer; also stops a slow request from being restarted every second.
    this.nextChange = Date.now() + 30_000;
    this.request = this.api.lives(pool.map((c) => c.handle)).subscribe({
      next: ({ lives }) => this.choose(pool, lives),
      error: () => (this.nextChange = Date.now() + RETRY)
    });
  }

  /** New Year titles first, then the channel seen the longest ago, at random among equals. */
  private choose(pool: Channel[], lives: LiveStream[]) {
    const onAir = lives
      .filter((live) => /^[\w-]{11}$/.test(live.video))
      .flatMap((live) => {
        const found = pool.find((c) => c.handle === live.channel);
 return found ? [{ ...live, found, seen: this.shown.lastIndexOf(live.channel), order: Math.random() }] : [];
      });
    // The midnight slot belongs to franceinfo; the other French channels only stand in.
    const franceinfo = this.french ? onAir.find((live) => live.channel === 'franceinfo') : undefined;
    if (franceinfo) {
      // Already on screen: do not reload the video.
      if (this.current !== franceinfo.found) {
 this.show(franceinfo.found, franceinfo.video, franceinfo.newYear);
      }
      this.nextChange = Infinity;
      return;
    }
    // Change country, except during the French slot.
    let others = onAir.filter((live) => this.french || live.found.country !== this.current?.country);
    if (!this.french) {
      // A French channel every third change, as long as one is live.
      const recent = this.shown.slice(-2);
      const due = recent.length === 2 && !recent.some((handle) => FRENCH.some((c) => c.handle === handle));
      const wanted = others.filter((live) => FRENCH.includes(live.found) === due);
      others = wanted.length ? wanted : others;
    }
    const newYear = others.filter((live) => live.newYear);
    const [best] = (newYear.length ? newYear : others).sort((a, b) => a.seen - b.seen || a.order - b.order);
    if (!best) {
      this.nextChange = Date.now() + RETRY;
      return;
    }
    // The French slot keeps its video unless a New Year one shows up.
    if (this.french && !best.newYear && pool.includes(this.current!)) {
      this.nextChange = Date.now() + ROTATION;
      return;
    }
    this.show(best.found, best.video, best.newYear);
  }

  private show(channel: Channel, video: string, newYear: boolean) {
    this.current = channel;
    this.shown.push(channel.handle);
    // A French New Year live stays until the end of its slot.
    this.nextChange = this.french && newYear ? Infinity : Date.now() + ROTATION;
    // Muted: the party music keeps playing, and browsers only autoplay muted videos.
    this.url = this.sanitizer.bypassSecurityTrustResourceUrl(
      `https://www.youtube.com/embed/${video}?autoplay=1&mute=1&playsinline=1`
    );
  }
}
