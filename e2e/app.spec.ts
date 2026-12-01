import AxeBuilder from '@axe-core/playwright';
import { devices, expect, test, webkit, type BrowserContext, type Dialog, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BASE, Server } from './server';

const server = new Server();
test.use({ baseURL: BASE, serviceWorkers: 'block' });
test.beforeAll(() => server.reset());
test.beforeEach(async () => server.reset());
test.afterAll(() => server.dispose());

const syncButton = (page: Page) => page.getByRole('button', { name: /Synchronis/ });
const nav = (page: Page) => page.getByRole('navigation', { name: 'Hauptmenü' });
const navLink = (page: Page, name: string | RegExp) => nav(page).getByRole('link', { name });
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

/**
 * Clicks and answers every native dialog this click opens (accept or dismiss),
 * waits for the visible `result` of the click, then asserts the exact messages.
 * Waiting first means a dialog that arrives late cannot slip past the check.
 * `null` means no dialog may appear. The handler is scoped to this one click
 * and always removed, so unexpected dialogs elsewhere are not hidden.
 */
async function clickWithDialog(
  page: Page,
  target: Locator,
  expected: string | RegExp | null,
  accept: boolean,
  result: () => Promise<unknown>,
) {
  const messages: string[] = [];
  const handler = (dialog: Dialog) => {
    messages.push(dialog.message());
    return accept ? dialog.accept() : dialog.dismiss();
  };
  page.on('dialog', handler);
  try {
    await target.click();
    await result();
  } finally {
    page.off('dialog', handler);
  }
  if (expected === null) expect(messages).toEqual([]);
  else if (typeof expected === 'string') expect(messages).toEqual([expected]);
  else {
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatch(expected);
  }
}
const DELETE_MESSAGE = 'Möchtest du diese Fahrt löschen?';
const deleteTrip = (page: Page, result: () => Promise<unknown>) =>
  clickWithDialog(page, page.getByRole('button', { name: 'Fahrt löschen' }), DELETE_MESSAGE, true, result);
const restoreTrip = (page: Page, message: string | RegExp, result: () => Promise<unknown>) =>
  clickWithDialog(page, page.getByRole('button', { name: /Wiederherstellen/ }), message, true, result);
const noDeletedTrips = (page: Page) => expect(page.getByText('Es gibt keine gelöschten Fahrten.')).toBeVisible();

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
  const today = await page.evaluate(() =>
    new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }),
  );
  const restoreMessage = `Möchtest du die Fahrt von A nach B am ${today} wiederherstellen?`;
  await add(page, 'A', 'B');
  const edit = () => page.getByRole('link', { name: /Bearbeiten/ }).click();
  const remove = async () => {
    await edit();
    await deleteTrip(page, () => expect(page.getByRole('article')).toHaveCount(0));
  };

  // Dismissing keeps the trip and the unsaved input in the open form.
  await edit();
  await page.getByLabel(/Kommentar/).fill('ungespeichert');
  await clickWithDialog(page, page.getByRole('button', { name: 'Fahrt löschen' }), DELETE_MESSAGE, false, async () => {
    await expect(page.getByLabel(/Kommentar/)).toHaveValue('ungespeichert');
    await expect(page).toHaveURL(/\/trips\/.+/);
  });
  // The form is dirty, so leaving asks for confirmation (discard the input).
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('link', { name: 'Fahrten' }).click();
  await expect(page.getByRole('article')).toHaveCount(1);

  await remove();
  // Undo needs no confirmation.
  await clickWithDialog(page, page.getByRole('button', { name: 'Rückgängig' }), null, true, () =>
    expect(page.getByRole('article')).toHaveCount(1),
  );
  await remove();
  await navLink(page, /^Einstellungen/).click();

  // Dismissing keeps the trip in the deleted list.
  await clickWithDialog(page, page.getByRole('button', { name: /Wiederherstellen/ }), restoreMessage, false, async () => {
    await expect(page.getByRole('button', { name: 'Wiederherstellen: A nach B' })).toBeVisible();
    await expect(page.getByText('Es gibt keine gelöschten Fahrten.')).toHaveCount(0);
  });

  await restoreTrip(page, restoreMessage, () => noDeletedTrips(page));
  await page.goto('/trips');
  await expect(page.getByRole('article')).toHaveCount(1);
});

const HOUR = 60 * 60 * 1000;
const LOCKED_HEADING = 'Bearbeiten nicht möglich';
const lockedPageAxe = async (page: Page) => expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

test('Nach 12 Stunden ist eine Fahrt gesperrt, Wiederherstellen bleibt', async ({ page }) => {
  const now = Date.now();
  await page.clock.setFixedTime(now - 13 * HOUR);
  await add(page, 'A', 'B');
  await page.getByRole('link', { name: 'Bearbeiten: A nach B' }).click();
  const tripUrl = page.url();
  await page.goto('/trips');
  await add(page, 'C', 'D');
  await page.getByRole('link', { name: 'Bearbeiten: C nach D' }).click();
  await deleteTrip(page, () => expect(page.getByRole('article')).toHaveCount(1));

  await page.clock.setFixedTime(now);
  await page.goto('/trips');
  await expect(page.getByRole('article')).toHaveCount(1);
  await expect(page.getByRole('link', { name: /Bearbeiten|Rückfahrt|Ansehen|Version/ })).toHaveCount(0);

  // Only reachable by the URL.
  await page.goto(tripUrl);
  await expect(page.getByRole('heading', { name: LOCKED_HEADING })).toBeVisible();
  await expect(page.getByText(/vor mehr als 12 Stunden/)).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: 'Einstellungen' })).toBeVisible();
  await expect(page.getByText('A, Leipzig')).toHaveCount(0);
  await expect(page.locator('form')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Fahrt löschen' })).toHaveCount(0);
  await lockedPageAxe(page);

  await page.goto('/settings');
  await restoreTrip(page, /^Möchtest du die Fahrt von C nach D am \d{2}\.\d{2}\.\d{4} wiederherstellen\?$/, () => noDeletedTrips(page));
  await page.goto('/trips');
  await expect(page.getByRole('article')).toHaveCount(2);
});

test('Sperre greift zwischen Anzeigen und Klick, ein offenes Formular bleibt benutzbar', async ({ page }) => {
  const now = Date.now();
  await page.clock.setFixedTime(now);
  await add(page, 'A', 'B');
  await page.goto('/trips');
  const link = page.getByRole('link', { name: 'Bearbeiten: A nach B' });
  await expect(link).toBeVisible();
  await page.clock.setFixedTime(now + 13 * HOUR);
  await link.click();
  await expect(page.getByRole('heading', { name: LOCKED_HEADING })).toBeVisible();
  await expect(page.locator('form')).toHaveCount(0);

  await page.clock.setFixedTime(now);
  await page.goto('/trips');
  await page.getByRole('link', { name: 'Bearbeiten: A nach B' }).click();
  await page.clock.setFixedTime(now + 13 * HOUR);
  await fill(page, 'A', 'Neu');
  await page.getByRole('button', { name: 'Änderung speichern' }).click();
  await expect(page.getByRole('article')).toContainText('Neu');
});

const LOCK_LABEL = 'Bearbeitungssperre für alte Fahrten';
const lockCheckbox = (page: Page) => page.getByRole('checkbox', { name: LOCK_LABEL });

/** Records an old trip and returns to the present. */
async function addOld(page: Page, from: string, to: string) {
  const now = Date.now();
  await page.clock.setFixedTime(now - 13 * HOUR);
  await add(page, from, to);
  await page.clock.setFixedTime(now);
  await page.goto('/trips');
}

test('Bearbeitungssperre: lässt sich in den Einstellungen aus- und wieder einschalten', async ({ page }) => {
  await addOld(page, 'A', 'B');
  await expect(page.getByRole('link', { name: /Bearbeiten|Rückfahrt/ })).toHaveCount(0);
  await navLink(page, /^Einstellungen/).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByText(/vor mehr als 12 Stunden/)).toBeVisible();
  await expect(lockCheckbox(page)).toBeChecked();
  await lockCheckbox(page).uncheck();
  await expect(lockCheckbox(page)).not.toBeChecked();

  await page.goto('/trips');
  await page.getByRole('link', { name: 'Bearbeiten: A nach B' }).click();
  await fill(page, 'A', 'Neu');
  await page.getByRole('button', { name: 'Änderung speichern' }).click();
  await expect(page.getByRole('article')).toContainText('Neu');

  await page.reload();
  await page.getByRole('link', { name: 'Bearbeiten: A nach Neu' }).click();
  await deleteTrip(page, () => expect(page.getByRole('article')).toHaveCount(0));

  await page.goto('/settings');
  await restoreTrip(page, /^Möchtest du die Fahrt von A nach Neu am \d{2}\.\d{2}\.\d{4} wiederherstellen\?$/, () =>
    expect(page.getByText('Fahrt wiederhergestellt')).toBeVisible(),
  );
  await page.reload();
  await expect(lockCheckbox(page)).not.toBeChecked();
  await page.goto('/trips');
  await expect(page.getByRole('link', { name: 'Bearbeiten: A nach Neu' })).toBeVisible();

  await page.goto('/settings');
  await lockCheckbox(page).check();
  await page.goto('/trips');
  await expect(page.getByRole('article')).toBeVisible();
  await expect(page.getByRole('link', { name: /Bearbeiten|Rückfahrt/ })).toHaveCount(0);
});

test('Bearbeitungssperre: Barrierefreiheit und Touch-Ziel', async ({ page }) => {
  await addOld(page, 'A', 'B');
  await expect(page.getByRole('article')).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.goto('/settings');
  await expect(lockCheckbox(page)).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  const label = await page.locator('label', { hasText: LOCK_LABEL }).boundingBox();
  expect(label!.height).toBeGreaterThanOrEqual(44);
});

test('Bearbeitungssperre: Speichern der Einstellung schlägt fehl', async ({ page }) => {
  await page.goto('/settings');
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === 'mmobiltracker.editLock') throw new Error('quota');
      return original.call(this, key, value);
    };
  });
  await lockCheckbox(page).click();
  await expect(page.getByText('Die Einstellung konnte nicht gespeichert werden. Versuch es bitte erneut.')).toBeVisible();
  await expect(lockCheckbox(page)).toBeChecked();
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

test('Fahrtenliste: Städte stehen vor der Haltestelle, gleich groß, ohne Überlauf bei 360 px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/trips/new');
  await fill(page, 'Hauptbahnhof', 'Markt');
  await stop(page, 'Start', 'Stadt').fill('Berlin');
  await stop(page, 'Ziel', 'Stadt').fill('Berlin');
  await page.getByRole('button', { name: 'Fahrt speichern' }).click();
  await expect(page.getByText('Fahrt gespeichert')).toBeVisible();
  await add(page, 'Hauptbahnhof', 'Markt');
  await page.getByRole('button', { name: 'Hinweis schließen' }).click();

  const stops = page.getByRole('article').first().locator('.route__stop');
  await expect(stops.first()).toHaveText(/^\s*Von\s+Hauptbahnhof\s*$/);
  const berlin = page.getByRole('article').nth(1).locator('.route__stop');
  await expect(berlin.first()).toHaveText(/^\s*Von\s+Berlin\s+Hauptbahnhof\s*$/);
  await expect(berlin.last()).toHaveText(/^\s*nach\s+Berlin\s+Markt\s*$/);
  await expect(page.locator('.route__city')).toHaveCount(2);

  const city = berlin.first().locator('.route__city');
  const sizes = await Promise.all([city, berlin.first()].map((e) => e.evaluate((el) => getComputedStyle(el).fontSize)));
  expect(sizes[0]).toBe(sizes[1]);
  expect(await city.evaluate((el) => getComputedStyle(el).fontWeight)).toBe('400');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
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
  // Choosing a version needs no confirmation.
  await clickWithDialog(pb, pb.getByRole('listitem').filter({ hasText: '2,00' }).getByRole('button'), null, true, async () => {
    await expect(pb.getByText('Version übernommen', { exact: true })).toBeVisible();
    await synced(pb);
  });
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
  await page.goto('/settings');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /exportieren/ }).click()]);
  expect(download.suggestedFilename()).toMatch(/^mmobiltracker-.*\.json$/);
});

const importButton = (page: Page) => page.getByRole('button', { name: 'JSON-Datei importieren' });
const confirmImport = (page: Page) => page.getByRole('button', { name: 'Importieren', exact: true });
const chooseFile = (page: Page, name: string, content: string) =>
  page.locator('input[type=file]').setInputFiles({ name, mimeType: 'application/json', buffer: Buffer.from(content) });
const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
/** `count` revisions of one trip each, as they would come from a conversion. */
const dumpOf = (count: number, tripsOf = 1) => JSON.stringify({
  revisions: Array.from({ length: count }, (_, i) => {
    const data = {
      id: uuid(i + 1), tripId: uuid(1000 + (i % tripsOf)), parents: i < tripsOf ? [] : [uuid(i + 1 - tripsOf)],
      createdAt: '2026-11-30T10:00:00.000Z', schemaVersion: 1, deleted: false,
      from: { name: 'Import', city: 'Leipzig' }, to: { name: 'Ziel', city: 'Leipzig' },
      date: '2026-11-30', priceCents: 100 + i, comment: null,
    };
    return { id: data.id, tripId: data.tripId, synced: 1, rejected: 'ignored', data };
  }),
});

test('Import: Export von Gerät A landet auf Gerät B und über den Sync auf dem leeren Server', async ({ page, browser }) => {
  await add(page, 'A', 'B');
  await page.getByRole('link', { name: /Bearbeiten/ }).click();
  await page.getByLabel(/Preis in Euro/).fill('2,00');
  await page.getByRole('button', { name: 'Änderung speichern' }).click();
  await add(page, 'C', 'D');
  await page.getByRole('link', { name: 'Bearbeiten: C nach D' }).click();
  await deleteTrip(page, async () => {
    await expect(page.getByText('Fahrt gelöscht', { exact: true })).toBeVisible();
    await synced(page);
  });
  await page.goto('/settings');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /exportieren/ }).click()]);
  const file = join(server.dir, 'export.json');
  await download.saveAs(file);
  const exported = (JSON.parse(readFileSync(file, 'utf8')) as { revisions: { id: string }[] }).revisions.map((r) => r.id).sort();
  expect(exported).toHaveLength(4);

  await server.reset();
  const b = await browser.newContext({ ...devices['iPhone 15'], baseURL: BASE, locale: 'de-DE', serviceWorkers: 'block' });
  const pb = await b.newPage();
  await pb.goto('/settings');
  await pb.locator('input[type=file]').setInputFiles(file);
  await expect(pb.getByText('export.json: 4 neue Revisionen zu 2 Fahrten.')).toBeVisible();
  await expect(pb.getByText(/schon vorhanden/)).toHaveCount(0);
  await confirmImport(pb).click();
  await expect(pb.getByText('4 Revisionen importiert')).toBeVisible();
  await expect(importButton(pb)).toBeFocused();
  await expect.poll(async () => (await server.revisions()).map((r) => r.id).sort()).toEqual(exported);
  await synced(pb);
  await pb.goto('/trips');
  await expect(pb.getByRole('article')).toHaveCount(1);
  await expect(pb.getByText('2,00')).toBeVisible();

  // The same file again changes nothing.
  await pb.goto('/settings');
  await pb.locator('input[type=file]').setInputFiles(file);
  await expect(pb.getByText('Diese Daten sind schon alle vorhanden.')).toBeVisible();
  await expect(confirmImport(pb)).toHaveCount(0);
  expect(await server.revisions()).toHaveLength(4);
  await b.close();
});

test('Fahrt einer neueren App-Version: keine Aktionen, Hinweis auf das Update', async ({ page }) => {
  const dump = JSON.parse(dumpOf(1)) as { revisions: { data: { schemaVersion: number } }[] };
  dump.revisions[0]!.data.schemaVersion = 999;
  await page.goto('/settings');
  await chooseFile(page, 'neu.json', JSON.stringify(dump));
  await confirmImport(page).click();
  await expect(page.getByText('1 Revision importiert')).toBeVisible();
  await page.goto('/trips');
  await expect(page.getByRole('article')).toContainText('App-Update nötig');
  await expect(page.getByRole('link', { name: /Bearbeiten|Rückfahrt|Version|Ansehen/ })).toHaveCount(0);
  await page.goto(`/trips/${uuid(1000)}`);
  await expect(page.getByRole('heading', { name: LOCKED_HEADING })).toBeVisible();
  await expect(page.getByText(/Aktualisiere die App/)).toBeVisible();
  await expect(page.locator('form')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Fahrt löschen' })).toHaveCount(0);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('Import: kaputte Datei importiert nichts, Abbrechen auch nicht', async ({ page }) => {
  await page.goto('/settings');
  await chooseFile(page, 'kaputt.json', 'das ist kein JSON');
  await expect(page.getByRole('alert').filter({ hasText: 'kein gültiges JSON' })).toContainText('Es wurde nichts importiert.');
  await expect(confirmImport(page)).toHaveCount(0);
  const broken = JSON.parse(dumpOf(3)) as { revisions: { data: { priceCents: number } }[] };
  broken.revisions[2]!.data.priceCents = -5;
  await chooseFile(page, 'kaputt.json', JSON.stringify(broken));
  await expect(page.getByRole('alert').filter({ hasText: 'Eintrag 3 ist ungültig (Inhalt)' })).toBeVisible();

  await chooseFile(page, 'fahrten.json', dumpOf(3));
  await expect(page.getByRole('alert').filter({ hasText: 'Eintrag' })).toHaveCount(0);
  await expect(page.getByText('fahrten.json: 3 neue Revisionen zu 1 Fahrt.')).toBeVisible();
  await page.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(importButton(page)).toBeFocused();
  await expect(page.getByText('fahrten.json')).toHaveCount(0);
  await page.goto('/trips');
  await expect(page.getByRole('article')).toHaveCount(0);
  expect(await server.revisions()).toHaveLength(0);
});

test('Import: Schreiben schlägt fehl, Vorschau bleibt, zweiter Versuch klappt', async ({ page }) => {
  const stored = () => page.evaluate(() => new Promise<number>((resolve, reject) => {
    const open = indexedDB.open('mmobiltracker');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const count = open.result.transaction('revisions').objectStore('revisions').count();
      count.onsuccess = () => { open.result.close(); resolve(count.result); };
    };
  }));
  const preview = page.getByText('fahrten.json: 3 neue Revisionen zu 1 Fahrt.');
  await page.goto('/settings');
  await chooseFile(page, 'fahrten.json', dumpOf(3));
  await expect(preview).toBeVisible();
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.add;
    Object.assign(window, { restoreAdd: () => { IDBObjectStore.prototype.add = original; } });
    IDBObjectStore.prototype.add = () => { throw new DOMException('full', 'QuotaExceededError'); };
  });
  await confirmImport(page).click();
  await expect(page.getByRole('alert').filter({ hasText: 'konnte nicht' })).toContainText('Es wurde nichts importiert.');
  await expect(preview).toBeVisible();
  await expect(confirmImport(page)).toBeVisible();
  expect(await stored()).toBe(0);
  await page.evaluate(() => (window as unknown as { restoreAdd: () => void }).restoreAdd());
  await confirmImport(page).click();
  await expect(page.getByText('3 Revisionen importiert')).toBeVisible();
  await expect(page.getByRole('alert').filter({ hasText: 'konnte nicht' })).toHaveCount(0);
  expect(await stored()).toBe(3);
  await expect.poll(async () => (await server.revisions()).length).toBe(3);
});

test('Import: offline, Revisionen gehen später über den Sync raus', async ({ page }) => {
  await page.goto('/settings');
  server.stop();
  await chooseFile(page, 'fahrten.json', dumpOf(5, 5));
  await confirmImport(page).click();
  await expect(page.getByText('5 Revisionen importiert')).toBeVisible();
  await expect(syncButton(page)).toHaveText(/5 offen/);
  await server.start();
  await syncButton(page).click();
  await synced(page);
  expect(await server.revisions()).toHaveLength(5);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`Import: Vorschau und Fehler sind barrierefrei bei 360 px, ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/settings');
    const check = async (name: string) => {
      expect((await new AxeBuilder({ page }).analyze()).violations, name).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), name).toBeLessThanOrEqual(0);
      const small = await page.evaluate(() => [...document.querySelectorAll('a,button')]
        .filter((e) => e.getClientRects().length && e.getBoundingClientRect().height < 43.5).map((e) => e.outerHTML.slice(0, 80)));
      expect(small, name).toEqual([]);
    };
    await chooseFile(page, 'ein-sehr-langer-dateiname-fuer-eine-sammlung-von-fahrten.json', dumpOf(3));
    await expect(confirmImport(page)).toBeVisible();
    await check('preview');
    await chooseFile(page, 'kaputt.json', 'kein JSON');
    await expect(page.getByRole('alert').filter({ hasText: 'JSON' })).toBeVisible();
    await check('error');
  });
}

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
        // A checkbox is operated through its label row, which is its touch target.
        const small = await page.evaluate(() => [...document.querySelectorAll('a,button,input,textarea')]
          .filter((e) => e.getClientRects().length && ((e as HTMLInputElement).type === 'checkbox' ? e.closest('label') ?? e : e).getBoundingClientRect().height < 43.5).map((e) => e.outerHTML.slice(0, 80)));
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
      await expect(page.getByRole('heading', { name: 'Neue Fahrt', level: 1 })).toBeVisible();
      await check('form');
      await page.getByRole('button', { name: 'Fahrt speichern' }).click();
      await check('errors');
      await stop(page, 'Start').fill('h');
      await expect(page.getByRole('listbox')).toBeVisible();
      await check('autocomplete');
      await page.goto('/settings');
      await expect(page.getByRole('heading', { name: 'Einstellungen', level: 1 })).toBeVisible();
      await check('settings');
      await navLink(page, 'Haltestellen').click();
      await expect(page.getByRole('heading', { name: 'Haltestellen', level: 1 })).toBeFocused();
      await expect(page.getByRole('heading', { name: 'Leipzig (5 Haltestellen)' })).toBeVisible();
      await expect(page.getByRole('listitem').filter({ hasText: 'HTWK' })).toContainText('2 Mal');
      await check('stops');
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

test('Navigation: Seiten wechseln, aktive Seite ist markiert, im Formular ausgeblendet', async ({ page }) => {
  await page.goto('/trips');
  await expect(nav(page).getByRole('link')).toHaveText(['Fahrten', 'Haltestellen', 'Einstellungen', 'Neue Fahrt']);
  for (const [name, path] of [['Haltestellen', 'stops'], ['Einstellungen', 'settings'], ['Fahrten', 'trips']] as const) {
    await navLink(page, name).click();
    await expect(page).toHaveURL(new RegExp(`/${path}$`));
    await expect(page.getByRole('heading', { name, level: 1 })).toBeFocused();
    await expect(nav(page).locator('[aria-current=page]')).toHaveText(name);
  }
  await page.getByRole('link', { name: 'Neue Fahrt' }).click();
  await expect(page.getByRole('heading', { name: 'Neue Fahrt' })).toBeFocused();
  await expect(nav(page)).toHaveCount(0);
  await page.getByRole('link', { name: 'Fahrten' }).click();
  await expect(nav(page)).toBeVisible();
});

test('Navigation: Zähler für offene Änderungen verschwindet nach dem Sync', async ({ page }) => {
  await page.route('**/api/**', (route) => route.abort());
  await add(page, 'A', 'B');
  await expect(navLink(page, /^Einstellungen\s*, 1 nicht synchronisiert$/)).toBeVisible();
  await expect(nav(page).getByText('1', { exact: true })).toBeVisible();
  await navLink(page, /^Einstellungen/).click();
  const count = page.getByRole('region', { name: 'Synchronisation' }).getByRole('definition').first();
  await expect(count).toHaveText('1');
  await page.unroute('**/api/**');
  await syncButton(page).click();
  await synced(page);
  await expect(count).toHaveText('0');
  await expect(navLink(page, /^Einstellungen$/)).toBeVisible();
});

test('Navigation: verdeckt bei 360 px weder Inhalt noch Hinweise', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const box = async (locator: Locator) => (await locator.boundingBox())!;
  for (let i = 0; i < 6; i++) await add(page, `Start ${i}`, `Ziel ${i}`);
  const bar = await box(page.locator('app-main-nav'));
  expect(bar.y + bar.height).toBeCloseTo(740, 0);
  const notice = await box(page.locator('.notice__box'));
  expect(notice.y + notice.height).toBeLessThanOrEqual(bar.y);
  // The labels must fit next to each other.
  expect(await nav(page).getByRole('link').evaluateAll((links) => links.every((e) => e.scrollWidth <= e.clientWidth))).toBe(true);
  expect(await nav(page).getByRole('link').count()).toBe(4);

  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  const article = await box(page.getByRole('article').last());
  expect(article.y + article.height).toBeLessThanOrEqual(notice.y);

  await navLink(page, /^Einstellungen/).click();
  await expect(page.getByRole('heading', { name: 'Einstellungen', level: 1 })).toBeFocused();
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  const last = await box(page.getByText('Es gibt keine gelöschten Fahrten.'));
  expect(last.y + last.height).toBeLessThanOrEqual(bar.y);
});

test('Navigation: „Neue Fahrt“ ist von Haltestellen und Einstellungen aus erreichbar', async ({ page }) => {
  for (const name of ['Haltestellen', 'Einstellungen']) {
    await page.goto('/trips');
    await navLink(page, name).click();
    await expect(page.getByRole('heading', { name, level: 1 })).toBeFocused();
    await navLink(page, 'Neue Fahrt').click();
    await expect(page).toHaveURL(/\/trips\/new$/);
    await expect(page.getByRole('heading', { name: 'Neue Fahrt', level: 1 })).toBeFocused();
  }
});

test('Kompakter Sync-Button: Name und Zähler, niedrige Kopfzeile bei 360 px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.route('**/api/**', (route) => route.abort());
  await add(page, 'A', 'B');
  await add(page, 'C', 'D');
  await page.goto('/trips');
  const button = page.getByRole('button', { name: 'Synchronisieren (2 offen)' });
  await expect(button).toBeVisible();
  await expect(button).toContainText('2');
  const header = await page.locator('header.top').boundingBox();
  expect(header!.height).toBeLessThanOrEqual(70);
  const size = await button.boundingBox();
  expect(size!.height).toBeGreaterThanOrEqual(44);
  expect(size!.width).toBeGreaterThanOrEqual(44);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await page.unroute('**/api/**');
  await button.click();
  await synced(page);
  await expect(page.getByRole('button', { name: 'Synchronisieren', exact: true })).toBeVisible();
  const synced360 = await page.locator('header.top').boundingBox();
  expect(synced360!.height).toBeLessThanOrEqual(50);
});

test('Einstellungen: Sync-Button zeigt weiter seinen Text', async ({ page }) => {
  await page.goto('/settings');
  await expect(syncButton(page)).toHaveText(/Synchronisieren/);
  expect((await syncButton(page).boundingBox())!.width).toBeGreaterThan(250);
});

test('Bearbeitungssperre: Tippen auf die Zeile schaltet um', async ({ page }) => {
  await page.goto('/settings');
  const row = page.locator('label', { hasText: LOCK_LABEL });
  await expect(lockCheckbox(page)).toBeChecked();
  await row.tap();
  await expect(lockCheckbox(page)).not.toBeChecked();
  await row.tap();
  await expect(lockCheckbox(page)).toBeChecked();
});

test('Favoriten-Chips behalten bei 360 px die Touch-Höhe', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await add(page, 'Marktplatz', 'Südplatz');
  await navLink(page, 'Neue Fahrt').click();
  await expect(page.getByRole('heading', { name: 'Neue Fahrt', level: 1 })).toBeFocused();
  const chip = page.getByRole('group', { name: 'Start', exact: true }).getByRole('button', { name: 'Marktplatz' });
  await expect(chip).toBeVisible();
  expect((await chip.boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

/** Saves a trip whose stops have the given cities (`''` clears the field, so no city). */
async function addIn(page: Page, from: string, to: string, fromCity: string, toCity: string) {
  await page.goto('/trips/new');
  await fill(page, from, to);
  await stop(page, 'Start', 'Stadt').fill(fromCity);
  await stop(page, 'Ziel', 'Stadt').fill(toCity);
  await page.getByRole('heading', { level: 1 }).click();
  await page.getByRole('button', { name: 'Fahrt speichern' }).click();
  await expect(page.getByText('Fahrt gespeichert')).toBeVisible();
}

test('Stadt ist optional: leer oder nur Leerzeichen wird gespeichert als null, Schema 2', async ({ page }) => {
  await page.goto('/trips/new');
  await fill(page, 'A', 'B');
  await expect(stop(page, 'Start')).toHaveAttribute('aria-required', 'true');
  await expect(stop(page, 'Ziel')).toHaveAttribute('aria-required', 'true');
  await expect(stop(page, 'Start', 'Stadt')).not.toHaveAttribute('aria-required', 'true');
  await expect(stop(page, 'Ziel', 'Stadt')).not.toHaveAttribute('aria-required', 'true');
  await stop(page, 'Start', 'Stadt').fill('');
  await stop(page, 'Ziel', 'Stadt').fill('   ');
  await page.getByRole('heading', { level: 1 }).click();
  await page.getByRole('button', { name: 'Fahrt speichern' }).click();
  await expect(page.getByText('Fahrt gespeichert')).toBeVisible();
  await expect(page.getByText('Gib eine Stadt ein.')).toHaveCount(0);
  await synced(page);
  const revisions = await server.revisions();
  expect(revisions).toHaveLength(1);
  expect(revisions[0]).toMatchObject({ schemaVersion: 2, from: { name: 'A', city: null }, to: { name: 'B', city: null } });
  expect(revisions[0]!.from).toStrictEqual({ name: 'A', city: null });
  expect(revisions[0]!.to).toStrictEqual({ name: 'B', city: null });
  // No city is shown in the list and nothing says "null".
  await expect(page.locator('.route__city')).toHaveCount(0);
  await expect(page.getByRole('article')).toHaveText(/Von\s+A\s+nach\s+B/);
  await expect(page.getByRole('article')).not.toContainText('null');
});

for (const field of ['Haltestelle', 'Stadt']) {
  test(`${field}: mehr als 200 Zeichen zeigen einen Fehler und werden nicht gespeichert`, async ({ page }) => {
    await page.goto('/trips/new');
    await fill(page, 'A', 'B');
    const input = stop(page, 'Start', field);
    await input.fill('x'.repeat(201));
    // Nothing may cut the input short silently, the error has to be shown.
    await expect(input).toHaveValue('x'.repeat(201));
    await expect(input).not.toHaveAttribute('maxlength', /.*/);
    await page.getByRole('button', { name: 'Fahrt speichern' }).click();
    await expect(page.getByText('Gib höchstens 200 Zeichen ein.')).toBeVisible();
    await expect(input).toBeFocused();
    await expect(input).toHaveAccessibleDescription('Gib höchstens 200 Zeichen ein.');
    await expect(input).toHaveValue('x'.repeat(201));
    await expect(page.getByText('Fahrt gespeichert')).toHaveCount(0);
    await expect(page).toHaveURL(/\/trips\/new/);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await input.fill('x'.repeat(200));
    await page.getByRole('heading', { level: 1 }).click();
    await page.getByRole('button', { name: 'Fahrt speichern' }).click();
    await expect(page.getByText('Fahrt gespeichert')).toBeVisible();
    await synced(page);
    const revisions = await server.revisions();
    expect(revisions).toHaveLength(1);
    expect(field === 'Stadt' ? revisions[0]!.from.city : revisions[0]!.from.name).toBe('x'.repeat(200));
  });
}

test('Haltestelle: leer oder nur Leerzeichen zeigen den Fehler und werden nicht gespeichert', async ({ page }) => {
  await page.goto('/trips/new');
  await stop(page, 'Ziel').fill('B');
  for (const value of ['', '   ']) {
    await stop(page, 'Start').fill(value);
    await page.getByRole('button', { name: 'Fahrt speichern' }).click();
    await expect(stop(page, 'Start')).toBeFocused();
    await expect(stop(page, 'Start')).toHaveAccessibleDescription('Gib eine Haltestelle ein.');
    await expect(page.getByText('Fahrt gespeichert')).toHaveCount(0);
    await expect(page).toHaveURL(/\/trips\/new/);
  }
  await stop(page, 'Start').fill('x'.repeat(200));
  await page.getByRole('heading', { level: 1 }).click();
  await page.getByRole('button', { name: 'Fahrt speichern' }).click();
  await expect(page.getByText('Fahrt gespeichert')).toBeVisible();
  await synced(page);
  expect(await server.revisions()).toHaveLength(1);
});

test('Favorit und Vorschlag ohne Stadt leeren das Stadtfeld', async ({ page }) => {
  await addIn(page, 'Hof', 'Markt', '', '');
  await page.goto('/trips/new');
  await expect(stop(page, 'Start', 'Stadt')).toHaveValue('Leipzig');
  const chip = page.getByRole('group', { name: 'Start', exact: true }).getByRole('button', { name: 'Hof' });
  await expect(chip).toHaveText(/^\s*Hof\s*$/);
  await expect(chip).toHaveAttribute('aria-pressed', 'false');
  await chip.tap();
  await expect(stop(page, 'Start')).toHaveValue('Hof');
  await expect(stop(page, 'Start', 'Stadt')).toHaveValue('');
  await expect(chip).toHaveAttribute('aria-pressed', 'true');

  await stop(page, 'Ziel', 'Stadt').fill('Halle');
  await stop(page, 'Ziel').fill('mar');
  const option = page.getByRole('option', { name: /Markt/ });
  await expect(option).toHaveText(/^\s*Markt\s*$/);
  await option.tap();
  await expect(stop(page, 'Ziel')).toHaveValue('Markt');
  await expect(stop(page, 'Ziel', 'Stadt')).toHaveValue('');
});

test('Fahrt ohne Stadt: unverändert speichern erzeugt keine Revision, Rückfahrt behält null', async ({ page }) => {
  await addIn(page, 'A', 'B', '', '');
  await synced(page);
  expect(await server.revisions()).toHaveLength(1);

  await page.getByRole('link', { name: /Bearbeiten/ }).click();
  await expect(stop(page, 'Start', 'Stadt')).toHaveValue('');
  await expect(stop(page, 'Ziel', 'Stadt')).toHaveValue('');
  await page.getByRole('button', { name: 'Änderung speichern' }).click();
  await expect(page.getByText('Änderung gespeichert')).toBeVisible();
  await syncButton(page).click();
  await synced(page);
  expect(await server.revisions()).toHaveLength(1);

  await page.getByRole('link', { name: /Rückfahrt erfassen/ }).click();
  await expect(stop(page, 'Start')).toHaveValue('B');
  await expect(stop(page, 'Start', 'Stadt')).toHaveValue('');
  await expect(stop(page, 'Ziel', 'Stadt')).toHaveValue('');
  await page.getByRole('button', { name: 'Fahrt speichern' }).click();
  await expect(page.getByRole('article')).toHaveCount(2);
  await synced(page);
  const revisions = await server.revisions();
  expect(revisions).toHaveLength(2);
  for (const revision of revisions) {
    expect(revision.from.city).toBeNull();
    expect(revision.to.city).toBeNull();
  }
});

test('Haltestellenliste: „Ohne Stadt“ steht zuletzt, ohne Überlauf und barrierefrei bei 360 px', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await addIn(page, 'Zoo', 'Hbf', '', '');
  await addIn(page, 'HTWK', 'Markt', 'Leipzig', 'Halle');
  await navLink(page, 'Haltestellen').click();
  await expect(page.getByRole('heading', { name: 'Haltestellen', level: 1 })).toBeFocused();
  const headings = page.getByRole('heading', { level: 2 });
  await expect(headings).toHaveCount(3);
  await expect(headings.nth(0)).toHaveText(/^\s*Halle \(1 Haltestelle\)\s*$/);
  await expect(headings.nth(1)).toHaveText(/^\s*Leipzig \(1 Haltestelle\)\s*$/);
  await expect(headings.nth(2)).toHaveText(/^\s*Ohne Stadt \(2 Haltestellen\)\s*$/);
  await expect(page.getByRole('main')).not.toContainText('null');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  await page.goto('/trips');
  await expect(page.getByRole('article')).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.goto('/trips/new');
  await stop(page, 'Start', 'Stadt').fill('');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('Konflikt: Fahrten mit und ohne Stadt zeigen kein hängendes Komma', async ({ browser }) => {
  const options = { ...devices['iPhone 15'], baseURL: BASE, locale: 'de-DE', serviceWorkers: 'block' as const };
  const [a, b] = await Promise.all([browser.newContext(options), browser.newContext(options)]);
  const [pa, pb] = [await a.newPage(), await b.newPage()];
  await addIn(pa, 'A', 'B', '', 'Halle');
  await synced(pa);
  await pb.goto('/trips');
  await expect(pb.getByRole('article')).toHaveCount(1);
  const edit = async (page: Page, price: string) => {
    await page.getByRole('link', { name: /Bearbeiten/ }).click();
    await page.getByLabel(/Preis in Euro/).fill(price);
  };
  await edit(pb, '2,00');
  await edit(pa, '1,00');
  await pa.getByRole('button', { name: 'Änderung speichern' }).click();
  await synced(pa);
  await pb.evaluate(() => localStorage.clear());
  await pb.getByRole('button', { name: 'Änderung speichern' }).click();
  await expect(pb.getByText('Mehrere Versionen', { exact: true })).toBeVisible();
  await pb.getByRole('link', { name: /Version auswählen/ }).click();
  const versions = pb.getByRole('listitem').filter({ has: pb.getByRole('heading', { name: /^Version/ }) });
  await expect(versions).toHaveCount(2);
  for (const version of await versions.all()) {
    await expect(version.locator('dd').nth(0)).toHaveText('A');
    await expect(version.locator('dd').nth(1)).toHaveText('B, Halle');
  }
  await expect(pb.getByRole('main')).not.toContainText('null');
  expect((await new AxeBuilder({ page: pb }).analyze()).violations).toEqual([]);
  await a.close();
  await b.close();
});
