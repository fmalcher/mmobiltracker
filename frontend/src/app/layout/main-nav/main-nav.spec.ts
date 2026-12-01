import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TripStore } from '../../core/trip-store';
import { MainNav } from './main-nav';

describe('MainNav', () => {
  const pendingCount = signal(0);
  const rejectedCount = signal(0);

  async function render(pending: number, rejected: number) {
    pendingCount.set(pending);
    rejectedCount.set(rejected);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: TripStore, useValue: { pendingCount, rejectedCount } },
      ],
    });
    const fixture = TestBed.createComponent(MainNav);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    return {
      links: [...element.querySelectorAll('a')],
      badges: [...element.querySelectorAll('.tab__badge')].map((badge) => badge.textContent),
    };
  }

  it('links to the main pages', async () => {
    const { links, badges } = await render(0, 0);
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/trips',
      '/stops',
      '/settings',
      '/trips/new',
    ]);
    expect(badges).toEqual([]);
  });

  it('has the create link last, so the settings keep their place', async () => {
    const { links } = await render(0, 0);
    expect(links.at(-1)?.textContent).toContain('Neue Fahrt');
    expect(links[2]?.textContent).toContain('Einstellungen');
  });

  it('counts pending and rejected changes at the settings', async () => {
    const { links, badges } = await render(2, 1);
    expect(badges).toEqual(['3']);
    expect(links[2]?.textContent).toContain('3 nicht synchronisiert');
  });

  it('caps the visible number but not the spoken one', async () => {
    const { links, badges } = await render(150, 0);
    expect(badges).toEqual(['99+']);
    expect(links[2]?.textContent).toContain('150 nicht synchronisiert');
  });
});
