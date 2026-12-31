import { ChangeDetectionStrategy, Component, OnDestroy } from '@angular/core';
import { now as clockNow, parisNewYear, parisYear } from '../clock';

@Component({
  selector: 'app-countdown',
  imports: [],
  templateUrl: './countdown.html',
  styleUrl: './countdown.css',
  changeDetection: ChangeDetectionStrategy.Eager
})
export class Countdown implements OnDestroy {
  days = 0;
  hours = 0;
  minutes = 0;
  seconds = 0;
  year = 0;
  isNewYear = false;
  private timer: ReturnType<typeof setInterval>;

  constructor() {
    this.calculateCountdown();
    this.timer = setInterval(() => this.calculateCountdown(), 100);
  }

  ngOnDestroy() {
    clearInterval(this.timer);
  }

  private calculateCountdown() {
    const now = clockNow();
    this.year = parisYear(now);
    // True during the whole 1st of January in Paris.
    this.isNewYear = now.getTime() - parisNewYear(this.year) < 86400000;
    const total = Math.ceil((parisNewYear(this.year + 1) - now.getTime()) / 1000);

    this.days = Math.floor(total / 86400);
    this.hours = Math.floor((total % 86400) / 3600);
    this.minutes = Math.floor((total % 3600) / 60);
    this.seconds = total % 60;
  }
}
