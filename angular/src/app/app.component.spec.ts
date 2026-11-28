import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { AppComponent } from './app.component';

describe('AppComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      declarations: [AppComponent],
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(AppComponent);
    expect(fixture.componentInstance).toBeTruthy();
    fixture.destroy();
  });

  it('shows application health, configured devices, and live readings', fakeAsync(() => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    tick();

    httpMock.expectOne('/api/kestro/status').flush({ version: '1.0', status: 'Running' });
    httpMock.expectOne('/api/kestro/peripherals/summary').flush({
      gpio: ['board'],
      sensors: ['room'],
      displays: []
    });
    httpMock.expectOne('/api/kestro/peripherals/gpios').flush({
      inputs: [{ pin: 'button', value: true }],
      outputs: [],
      pulses: []
    });
    httpMock.expectOne('/api/kestro/peripherals/sensors').flush({ 'room.temperature': 21.5 });

    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.health-card strong')?.textContent).toContain('Online');
    expect(compiled.querySelector('.module-card h3')?.textContent).toContain('GPIO');
    expect(compiled.textContent).toContain('room.temperature');
    expect(compiled.textContent).toContain('21.5');
    expect(compiled.textContent).toContain('button');
    fixture.destroy();
  }));
});
