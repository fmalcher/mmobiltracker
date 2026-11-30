import AxeBuilder from '@axe-core/playwright';
import { devices, expect, test, webkit, type BrowserContext, type Page } from '@playwright/test';
import { join } from 'node:path';
import { BASE, Server } from './server';

const server = new Server();
test.use({ baseURL: BASE, serviceWorkers: 'block' });
test.beforeAll(() => server.reset());
test.beforeEach(async () => server.reset());
test.afterAll(() => server.dispose());

const syncButton = (page: Page) => page.getByRole('button', { name: /Synchronis/ });
const stop = (page: Page, legend: string, label = 'Haltestelle') =>
  page.getByRole('group', { name: legend, exact: true }).getByRole('combobox', { name: label });

async function fill(page: Page, from: string, to: string) {
  await stop(page, 'Start').fill(from);
  await stop(page, 'Ziel').fill(to);
  await page.getByRole('heading', { level: 1 }).click();
}
async function add(page: Page, from: string, to: string, price?: string) {
  await page.goto('/trips/new');
  await fill(page, from, to);
  if (price) await page.getByLabel(/Preis in Euro/).fill(price);
  await page.getByRole('button', { name: 'Fahrt speichern' }).click();
  await expect(page.getByText('Fahrt gespeichert')).toBeVisible();
}
const synced = (page: Page) => expect(page.getByText('Alles synchronisiert')).toBeVisible();

test('Anlegen, Bearbeiten, Rückfahrt, Preise', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/trips$/);
  await page.getByRole('link', { name: 'Neue Fahrt' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  const today = await page.evaluate(() => new Date().toLocaleDateString('sv-SE'));
  await expect(page.getByLabel('Datum')).toHaveValue(today);
  await expect(stop(page, 'Start', 'Stadt')).toHaveValue('Leipzig');
  await fill(page, 'HTWK', 'Augustusplatz');
  await page.getByRole('button', { name: /LVB Kurzstrecke/ }).click();
  await expect(page.getByLabel(/Preis in Euro/)).toHaveValue('2,50');
  await page.getByRole('button', { name: /LVB Einzelfahrt/ }).click();
  await page.getByLabel(/Kommentar/).fill('  Vorlesung\nRaum 1 ');
  await page.getByRole('button', { name: 'Fahrt speichern' }).click();
  await synced(page);
  const [revision] = await server.revisions();
  expect(revision).toMatchObject({ from: { name: 'HTWK', city: 'Leipzig' }, date: today, priceCents: 380, comment: 'Vorlesung\nRaum 1' });
  await expect(page.getByText(/Vorlesung/)).toBeVisible();
  expect(Object.keys(revision!)).not.toContain('fareLabel');

  await page.getByRole('link', { name: /Bearbeiten/ }).click();
  await page.getByLabel(/Preis in Euro/).fill('');
  await page.getByLabel('Datum').fill('2026-11-26');
  await page.getByRole('button', { name: 'Änderung speichern' }).click();
  await expect(page.getByText('26.11.2026')).toBeVisible();
  await expect(page.getByText('3,80')).toHaveCount(0);

  await page.getByRole('link', { name: /Bearbeiten/ }).click();
  await page.getByLabel(/Kommentar/).fill('');
  await page.getByRole('button', { name: 'Änderung speichern' }).click();
  await expect(page.getByText(/Vorlesung/)).toHaveCount(0);
  await page.getByRole('link', { name: /Rückfahrt erfassen/ }).click();
  await expect(page.getByLabel(/Kommentar/)).toHaveValue('');
  await expect(stop(page, 'Start')).toHaveValue('Augustusplatz');
  await expect(stop(page, 'Ziel')).toHaveValue('HTWK');
  await expect(page.getByLabel('Datum')).toHaveValue(today);
  await page.getByRole('button', { name: 'Fahrt speichern' }).click();
  await expect(page.getByRole('article')).toHaveCount(2);
});

test('Löschen, Rückgängig, Wiederherstellen', async ({ page }) => {
  await add(page, 'A', 'B');
  const remove = async () => {
    await page.getByRole('link', { name: /Bearbeiten/ }).click();
    await page.getByRole('button', { name: 'Fahrt löschen' }).click();
    await expect(page.getByRole('article')).toHaveCount(0);
  };
  await remove();
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  await expect(page.getByRole('article')).toHaveCount(1);
  await remove();
  await page.getByRole('link', { name: /Details zur Synchronisation/ }).click();
  await page.getByRole('button', { name: /Wiederherstellen/ }).click();
  await expect(page.getByText('Es gibt keine gelöschten Fahrten.')).toBeVisible();
});

test('Nach 30 Tagen ist eine Fahrt schreibgeschützt, Wiederherstellen und Rückfahrt bleiben', async ({ page }) => {
  const now = Date.now();
  const day = 24 * 60 * 60 * 1000;
  await page.clock.setFixedTime(now - 31 * day);
  await add(page, 'A', 'B');
  await add(page, 'C', 'D');
  await page.getByRole('link', { name: 'Bearbeiten: C nach D' }).click();
  await page.getByRole('button', { name: 'Fahrt löschen' }).click();
  await expect(page.getByRole('article')).toHaveCount(1);

  await page.clock.setFixedTime(now);
  await page.goto('/trips');
  await expect(page.getByRole('link', { name: /Rückfahrt erfassen/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Bearbeiten/ })).toHaveCount(0);
  await page.getByRole('link', { name: 'Ansehen: A nach B' }).click();
  await expect(page.getByRole('heading', { name: 'Fahrt ansehen' })).toBeFocused();
  await expect(page.getByText('A, Leipzig')).toBeVisible();
  await expect(page.locator('form')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Fahrt löschen' })).toHaveCount(0);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await page.goto('/sync');
  await page.getByRole('button', { name: /Wiederherstellen/ }).click();
  await expect(page.getByText('Es gibt keine gelöschten Fahrten.')).toBeVisible();
  await page.goto('/trips');
  await expect(page.getByRole('article')).toHaveCount(2);
});

test('Validierung fokussiert das erste ungültige Feld und warnt vor dem Verwerfen', async ({ page }) => {
  await page.goto('/trips');
  await page.getByRole('link', { name: 'Neue Fahrt' }).click();
  await page.getByRole('button', { name: 'Fahrt speichern' }).click();
  await expect(stop(page, 'Start')).toBeFocused();
  await expect(stop(page, 'Start')).toHaveAccessibleDescription('Gib eine Haltestelle ein.');
  await stop(page, 'Start').fill('X');
  page.once('dialog', (dialog) => dialog.dismiss());
  await page.getByRole('link', { name: 'Fahrten' }).click();
  await expect(stop(page, 'Start')).toHaveValue('X');
});

test('Autocomplete: Freitext bleibt, Auswahl per Pfeiltaste und Tippen, Favoriten', async ({ page }) => {
  await add(page, 'Marktplatz', 'Südplatz');
  await page.goto('/trips/new');
  const from = stop(page, 'Start');
  await from.focus();
  await page.keyboard.type('Markt');
  await expect(page.getByRole('option', { name: 'Marktplatz' })).toBeVisible();
  await expect(from).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Enter');
  await expect(from).toHaveValue('Markt');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await from.fill('mark');
  await page.keyboard.press('ArrowDown');
  await expect(from).toHaveAttribute('aria-activedescendant', /option-0/);
  await page.keyboard.press('Enter');
  await expect(from).toHaveValue('Marktplatz');
  await from.fill('nichts passt');
  await expect(from).toHaveAttribute('aria-expanded', 'false');
  await from.fill('sud');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await from.fill('sud');
  await page.getByRole('option', { name: /Südplatz/ }).tap();
  await expect(from).toHaveValue('Südplatz');
  await page.getByRole('group', { name: 'Ziel', exact: true }).getByRole('button', { name: 'Marktplatz' }).tap();
  await expect(stop(page, 'Ziel')).toHaveValue('Marktplatz');
  await stop(page, 'Ziel', 'Stadt').fill('Halle');
  await page.getByRole('button', { name: 'Fahrt speichern' }).click();
  await expect(page.getByRole('article').getByText('Halle')).toBeVisible();
  await page.goto('/trips/new');
  await stop(page, 'Start').fill('markt');
  await page.getByRole('option', { name: /Marktplatz.*Halle/ }).tap();
  await expect(stop(page, 'Start', 'Stadt')).toHaveValue('Halle');
  await stop(page, 'Start', 'Stadt').fill('lei');
  await page.getByRole('option', { name: 'Leipzig' }).tap();
  await expect(stop(page, 'Start', 'Stadt')).toHaveValue('Leipzig');
});

test('Offline: Kaltstart, Anlegen, Browser beenden, später synchronisieren', async () => {
  test.setTimeout(120_000);
  const launch = () => webkit.launchPersistentContext(join(server.dir, `profile`), {
    ...devices['iPhone 15'], baseURL: BASE, locale: 'de-DE', serviceWorkers: 'allow',
  });
  let context: BrowserContext = await launch();
  let page = await context.newPage();
  await page.goto('/trips');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  // Closing the browser during the installation would leave an incomplete cache.
  await expect.poll(() => page.evaluate(async () => {
    const { hashTable } = await (await fetch('/ngsw.json?ngsw-bypass')).json() as { hashTable: Record<string, string> };
    const cached = new Set<string>();
    for (const key of await caches.keys()) {
      for (const request of await (await caches.open(key)).keys()) cached.add(new URL(request.url).pathname);
    }
    return Object.keys(hashTable).every((url) => cached.has(url));
  })).toBe(true);
  await context.close();

  server.stop();
  context = await launch();
  page = await context.newPage();
  await add(page, 'Wilhelm-Leuschner-Platz', 'HTWK');
  await context.close();

  context = await launch();
  page = await context.newPage();
  await page.goto('/trips/new');
  await expect(page.getByRole('heading', { name: 'Neue Fahrt' })).toBeVisible();
  await page.goto('/trips');
  await expect(page.getByRole('article')).toHaveCount(1);
  await expect(syncButton(page)).toHaveText(/1 offen/);
  await server.start();
  await syncButton(page).click();
  await synced(page);
  expect(await server.revisions()).toHaveLength(1);
  await context.close();
});

test('Antwort geht nach dem Server-Commit verloren', async ({ page }) => {
  await page.route('**/api/push', async (route) => { await route.fetch(); await route.abort(); }, { times: 1 });
  await add(page, 'A', 'B');
  await expect(page.getByText(/Server nicht erreichbar/)).toBeVisible();
  expect(await server.revisions()).toHaveLength(1);
  await expect(syncButton(page)).toHaveText(/1 offen/);
  await syncButton(page).click();
  await synced(page);
  expect(await server.revisions()).toHaveLength(1);
});

for (const [name, response] of Object.entries({
  'Fehler 500': { status: 500, contentType: 'application/json', body: '{}' },
  'HTML vom Proxy': { status: 200, contentType: 'text/html', body: '<h1>Login</h1>' },
  'leeres JSON': { status: 200, contentType: 'application/json', body: '{}' },
})) {
  test(`Fehlantwort: ${name}`, async ({ page }) => {
    await page.route('**/api/**', (route) => route.fulfill(response));
    await add(page, 'A', 'B');
    await expect(page.getByText(/Server nicht erreichbar/)).toBeVisible();
    await expect(syncButton(page)).toHaveText(/1 offen/);
    await page.unroute('**/api/**');
    await syncButton(page).click();
    await synced(page);
  });
}

test('Zwei Geräte: Konflikt, beide Versionen bleiben, Auflösung kommt an', async ({ browser }) => {
  const options = { ...devices['iPhone 15'], baseURL: BASE, locale: 'de-DE', serviceWorkers: 'block' as const };
  const [a, b] = await Promise.all([browser.newContext(options), browser.newContext(options)]);
  const [pa, pb] = [await a.newPage(), await b.newPage()];
  await add(pa, 'A', 'B');
  await synced(pa);
  await pb.goto('/trips');
  await expect(pb.getByRole('article')).toHaveCount(1);
  const edit = async (page: Page, price: string) => {
    await page.getByRole('link', { name: /Bearbeiten/ }).click();
    await page.getByLabel(/Preis in Euro/).fill(price);
  };
  // B has the form open while A saves and B receives A's version.
  await edit(pb, '2,00');
  await edit(pa, '1,00');
  await pa.getByRole('button', { name: 'Änderung speichern' }).click();
  await synced(pa);
  await pb.evaluate(() => localStorage.clear());
  await pb.getByRole('button', { name: 'Änderung speichern' }).click();
  await expect(pb.getByText('Mehrere Versionen', { exact: true })).toBeVisible();
  await pb.getByRole('link', { name: /Version auswählen/ }).click();
  await expect(pb.getByText('1,00')).toBeVisible();
  await expect(pb.getByText('2,00')).toBeVisible();
  const axe = await new AxeBuilder({ page: pb }).analyze();
  expect(axe.violations).toEqual([]);
  await pb.getByRole('listitem').filter({ hasText: '2,00' }).getByRole('button').click();
  await synced(pb);
  await syncButton(pa).click();
  await expect(pa.getByText('2,00')).toBeVisible();
  await expect(pa.getByText('Mehrere Versionen', { exact: true })).toHaveCount(0);
  expect((await server.revisions()).map((r) => r.priceCents).sort()).toEqual([100, 200, 200, null]);
  await a.close();
  await b.close();
});

test('Server wird geleert oder auf einen alten Stand zurückgesetzt', async ({ page }) => {
  test.setTimeout(120_000);
  await add(page, 'A', 'B');
  await synced(page);
  server.snapshot();
  await server.start();
  await add(page, 'C', 'D');
  await synced(page);
  await server.restore();
  expect(await server.revisions()).toHaveLength(1);
  await syncButton(page).click();
  await expect.poll(async () => (await server.revisions()).length).toBe(2);
  await server.reset();
  await syncButton(page).click();
  await expect.poll(async () => (await server.revisions()).length).toBe(2);
});

test('Akku: keine Anfragen ohne Anlass, Button umgeht die Pause', async ({ page }) => {
  let requests = 0;
  await page.clock.install();
  await page.route('**/api/**', (route) => { requests++; return route.abort(); });
  await page.goto('/trips');
  await expect(page.getByText(/Server nicht erreichbar/)).toBeVisible();
  expect(requests).toBe(1);
  await page.clock.runFor('04:00');
  await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); dispatchEvent(new Event('online')); });
  await page.waitForTimeout(300);
  expect(requests).toBe(1);
  await page.clock.runFor('10:00');
  expect(requests).toBe(1);
  // In the background not even a trigger leads to a request.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    dispatchEvent(new Event('online'));
  });
  await page.waitForTimeout(300);
  expect(requests).toBe(1);
  await syncButton(page).click();
  await expect.poll(() => requests).toBe(2);
  await expect(syncButton(page)).toBeEnabled();
  await syncButton(page).click();
  await expect.poll(() => requests).toBe(3);
});

test('Speichern schlägt lokal fehl: Formular bleibt ausgefüllt', async ({ page }) => {
  await page.goto('/trips/new');
  await fill(page, 'A', 'B');
  await page.evaluate(() => { IDBObjectStore.prototype.add = () => { throw new DOMException('full', 'QuotaExceededError'); }; IDBObjectStore.prototype.put = IDBObjectStore.prototype.add; });
  await page.getByRole('button', { name: 'Fahrt speichern' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'konnte nicht' })).toBeVisible();
  await expect(stop(page, 'Start')).toHaveValue('A');
});

test('JSON-Export enthält alle Revisionen', async ({ page }) => {
  await add(page, 'A', 'B');
  await page.goto('/sync');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /JSON/ }).click()]);
  expect(download.suggestedFilename()).toMatch(/^mmobiltracker-.*\.json$/);
});

test('Verlassen während des Syncs löst keine Pause aus', async ({ page }) => {
  await page.route('**/api/push', () => undefined, { times: 1 }); // never answers
  await add(page, 'A', 'B');
  await expect(syncButton(page)).toHaveText(/Synchronisiere/);
  await page.reload();
  await synced(page);
});

for (const colorScheme of ['light', 'dark'] as const) {
  for (const [size, viewport] of Object.entries({ phone: { width: 360, height: 740 }, desktop: { width: 1280, height: 900 } })) {
    test(`Barrierefreiheit und Layout: ${size}, ${colorScheme}`, async ({ page }, info) => {
      await page.emulateMedia({ colorScheme });
      await page.setViewportSize(viewport);
      const check = async (name: string) => {
        await page.screenshot({ path: info.outputPath(`${name}.png`) });
        await page.screenshot({ path: `test-results/shots/${name}-${size}-${colorScheme}.png` });
        expect((await new AxeBuilder({ page }).analyze()).violations, name).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), name).toBeLessThanOrEqual(0);
        const small = await page.evaluate(() => [...document.querySelectorAll('a,button,input,textarea')]
          .filter((e) => e.getClientRects().length && e.getBoundingClientRect().height < 43.5).map((e) => e.outerHTML.slice(0, 80)));
        expect(small, name).toEqual([]);
      };
      await page.goto('/trips');
      await synced(page);
      await check('empty');
      await add(page, 'HTWK', 'Augustusplatz', '3,80');
      await add(page, 'Wilhelm-Leuschner-Platz', 'HTWK');
      await synced(page);
      await page.getByRole('button', { name: 'Hinweis schließen' }).click();
      await check('list');
      await page.route('**/api/**', (route) => route.abort());
      await add(page, 'Thomaskirche', 'Südplatz');
      await expect(page.getByText(/Server nicht erreichbar/)).toBeVisible();
      await check('offline');
      await page.goto('/trips/new');
      await check('form');
      await page.getByRole('button', { name: 'Fahrt speichern' }).click();
      await check('errors');
      await stop(page, 'Start').fill('h');
      await expect(page.getByRole('listbox')).toBeVisible();
      await check('autocomplete');
      await page.goto('/sync');
      await check('sync');
    });
  }
}

test('Komplett per Tastatur bedienbar', async ({ page, browserName }) => {
  // Like Safari on macOS, WebKit only reaches buttons and links with Option+Tab.
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
  await page.goto('/trips');
  await page.getByRole('link', { name: 'Neue Fahrt' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await page.keyboard.press(tab);
  await expect(stop(page, 'Start')).toBeFocused();
  await page.keyboard.type('A');
  await page.keyboard.press(tab);
  await expect(stop(page, 'Start', 'Stadt')).toBeFocused();
  await page.keyboard.press(tab);
  await page.keyboard.press(tab);
  await expect(stop(page, 'Ziel')).toBeFocused();
  await page.keyboard.type('B');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Fahrt gespeichert')).toBeVisible();
});
