import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, tick } from '@angular/core/testing';
import { of, throwError } from 'rxjs';

import { Home } from './home';
import { ApiCallService, QueuedSong } from '../api-call.service';
import { AudioService } from '../audio-service';

describe('Home', () => {
  let fixture: ComponentFixture<Home>;
  let api: jasmine.SpyObj<ApiCallService>;
  let audio: AudioService;
  let load: jasmine.Spy;
  const guestSong: QueuedSong = { id: 'a', title: 'Guest song', thumbnail: '', file: 'downloads/guest.mp3' };

  beforeEach(async () => {
    api = jasmine.createSpyObj('ApiCallService', ['hostSession', 'getDefaultTrack', 'getState', 'advance', 'reportPlayer', 'control', 'lives', 'time']);
    api.time.and.returnValue(of({ now: null }));
    api.lives.and.returnValue(of({ lives: [] }));
    api.reportPlayer.and.returnValue(of({ current: null, queue: [], history: [] }));
    api.control.and.returnValue(of({ current: guestSong, queue: [], history: [] }));
    api.hostSession.and.returnValue(of({ token: 'abc', publicUrl: 'http://pc:4200' }));
    api.getDefaultTrack.and.returnValue(
      of({ title: 'Default', thumbnail: '', file: 'downloads/default.mp3' })
    );
    api.getState.and.returnValue(of({ current: null, queue: [], history: [] }));
    api.advance.and.returnValue(of({ current: guestSong, queue: [], history: [] }));

    await TestBed.configureTestingModule({
      imports: [Home],
      providers: [{ provide: ApiCallService, useValue: api }]
    }).compileComponents();

    audio = TestBed.inject(AudioService);
    load = spyOn(audio, 'load');
    fixture = TestBed.createComponent(Home);
  });

  it('puts the guest link in the QR code and plays the New Year playlist', fakeAsync(() => {
    fixture.detectChanges();
    tick();

    expect(fixture.componentInstance.qrUrl).toBe('http://pc:4200/join?k=abc');
    expect(load).toHaveBeenCalledOnceWith('downloads/default.mp3');
    discardPeriodicTasks();
  }));

  it('lets the default song finish before playing a queued song', fakeAsync(() => {
    fixture.detectChanges();
    tick();
    api.getState.and.returnValue(of({ current: null, queue: [guestSong], history: [] }));
    tick(2000);
    expect(load).toHaveBeenCalledTimes(1);


    audio.skipCurrent();

    expect(api.advance).toHaveBeenCalledOnceWith('');
    expect(load.calls.mostRecent().args).toEqual(['downloads/guest.mp3']);
    discardPeriodicTasks();
  }));

  it('goes back to the previous default song', fakeAsync(() => {
    api.getDefaultTrack.and.returnValues(
      of({ title: 'One', thumbnail: '', file: 'one.mp3' }),
      of({ title: 'Two', thumbnail: '', file: 'two.mp3' }),
      of({ title: 'Three', thumbnail: '', file: 'three.mp3' })
    );
    api.advance.and.returnValue(of({ current: null, queue: [], history: [] }));
    fixture.detectChanges();
    tick();
    audio.skipCurrent();

    audio.goBack();
    expect(load.calls.mostRecent().args).toEqual(['one.mp3']);
    audio.skipCurrent();
    expect(load.calls.mostRecent().args).toEqual(['two.mp3']);
    discardPeriodicTasks();
  }));

  it('tries the default music again after three failures', fakeAsync(() => {
    const failure = throwError(() => ({ status: 502 }));
    api.getDefaultTrack.and.returnValues(
      failure,
      failure,
      failure,
      of({ title: 'Back', thumbnail: '', file: 'back.mp3' }),
      of({ title: 'Next', thumbnail: '', file: 'next.mp3' })
    );
    spyOn(console, 'error');
    fixture.detectChanges();
    tick();
    expect(load).not.toHaveBeenCalled();

    tick(10000);

    expect(load).toHaveBeenCalledOnceWith('back.mp3');
    discardPeriodicTasks();
  }));

  it('shows no QR code to a visitor without the host key', () => {
    api.hostSession.and.returnValue(throwError(() => ({ status: 403 })));
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('qrcode')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Host screen only');
  });
});
