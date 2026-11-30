import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { App } from './app';

describe('App', () => {
  it('announces notices in a live region', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const { SwUpdate } = await import('@angular/service-worker');
    TestBed.overrideProvider(SwUpdate, { useValue: { isEnabled: false } });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const { Notifier } = await import('./core/notifier');
    TestBed.inject(Notifier).show({ text: 'Fahrt gespeichert' });
    await fixture.whenStable();
    const region = (fixture.nativeElement as HTMLElement).querySelector('[role=status]');
    expect(region?.textContent).toContain('Fahrt gespeichert');
  });
});
