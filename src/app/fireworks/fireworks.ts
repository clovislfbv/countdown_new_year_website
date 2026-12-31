import { ChangeDetectionStrategy, Component, ElementRef, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { now, phaseAt } from '../clock';

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

/** New Year animation over the whole screen for the five minutes after midnight. */
@Component({
  selector: 'app-fireworks',
  template: `
    <div class="party" [hidden]="!active">
      <canvas #sky></canvas>
      <h1>Bonne année {{ year }} !</h1>
    </div>
  `,
  styleUrl: './fireworks.css',
  changeDetection: ChangeDetectionStrategy.Eager
})
export class Fireworks implements OnInit, OnDestroy {
  @ViewChild('sky', { static: true }) sky!: ElementRef<HTMLCanvasElement>;
  active = false;
  year = 0;
  private sparks: Spark[] = [];
  private frame = 0;
  private lastBurst = 0;
  private timer?: ReturnType<typeof setInterval>;

  ngOnInit() {
    this.check();
    this.timer = setInterval(() => this.check(), 200);
  }

  ngOnDestroy() {
    clearInterval(this.timer);
    cancelAnimationFrame(this.frame);
  }

  private check() {
    const date = now();
    const active = phaseAt(date) === 'party';
    if (active === this.active) {
      return;
    }
    this.active = active;
    this.year = date.getFullYear();
    if (active) {
      this.frame = requestAnimationFrame((time) => this.draw(time));
    } else {
      cancelAnimationFrame(this.frame);
      this.sparks = [];
    }
  }

  private draw(time: number) {
    const canvas = this.sky.nativeElement;
    const context = canvas.getContext('2d');
    if (!context) {
      return;
    }
    if (canvas.width !== window.innerWidth || canvas.height !== window.innerHeight) {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    }
    if (time - this.lastBurst > 350) {
      this.lastBurst = time;
      this.burst(canvas.width, canvas.height);
    }
    context.clearRect(0, 0, canvas.width, canvas.height);
    this.sparks = this.sparks.filter((spark) => spark.life > 0);
    for (const spark of this.sparks) {
      spark.x += spark.vx;
      spark.y += spark.vy;
      spark.vy += 0.04;
      spark.life -= 0.012;
      context.globalAlpha = Math.max(0, spark.life);
      context.fillStyle = spark.color;
      context.beginPath();
      context.arc(spark.x, spark.y, 3, 0, Math.PI * 2);
      context.fill();
    }
    this.frame = requestAnimationFrame((next) => this.draw(next));
  }

  private burst(width: number, height: number) {
    const x = width * (0.1 + Math.random() * 0.8);
    const y = height * (0.1 + Math.random() * 0.5);
    const color = `hsl(${Math.floor(Math.random() * 360)} 100% 65%)`;
    for (let i = 0; i < 80; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 1 + Math.random() * 5;
      this.sparks.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: 1, color });
    }
  }
}
