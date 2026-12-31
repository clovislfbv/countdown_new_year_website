import { TestBed, discardPeriodicTasks, fakeAsync, tick } from '@angular/core/testing';
import { of, throwError } from 'rxjs';

import { Sessions } from './sessions';
import { ApiCallService } from '../api-call.service';

describe('Sessions', () => {
  let api: jasmine.SpyObj<ApiCallService>;

  beforeEach(async () => {
    api = jasmine.createSpyObj('ApiCallService', ['getState', 'addSong', 'spo2ytburl']);
    api.getState.and.returnValue(of({ current: null, queue: [], history: [] }));
    await TestBed.configureTestingModule({
      imports: [Sessions],
      providers: [{ provide: ApiCallService, useValue: api }]
    }).compileComponents();
  });

  it('adds a YouTube link to the queue', () => {
    api.addSong.and.returnValue(of([JSON.stringify({ status: 'success' })]));
    const component = TestBed.createComponent(Sessions).componentInstance;

    component.selectSong({ value: 'https://youtu.be/x' });

    expect(api.addSong).toHaveBeenCalledOnceWith('https://youtu.be/x');
    expect(component.status).toBe('Added to the queue!');
  });

  it('asks to scan the QR code when the token is refused', fakeAsync(() => {
    api.getState.and.returnValue(throwError(() => ({ status: 403 })));
    const fixture = TestBed.createComponent(Sessions);
    fixture.detectChanges();
    tick();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Scan the QR code');
    discardPeriodicTasks();
  }));
});
