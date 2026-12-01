import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import type { TripRevision } from '@mmobiltracker/shared';
import { Notifier } from '../../../core/notifier';
import { DumpError, describeDumpError, parseDump } from '../../../core/trip-dump';
import { TripStore } from '../../../core/trip-store';

interface Selection {
  name: string;
  revisions: TripRevision[];
  added: number;
  skipped: number;
  trips: number;
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

@Component({
  selector: 'app-trip-import',
  styleUrl: './trip-import.scss',
  templateUrl: './trip-import.html',
})
export class TripImport {
  readonly #store = inject(TripStore);
  readonly #notifier = inject(Notifier);
  readonly #injector = inject(Injector);
  protected readonly picker = viewChild.required<ElementRef<HTMLButtonElement>>('picker');
  protected readonly preview = viewChild<ElementRef<HTMLElement>>('preview');

  protected readonly selection = signal<Selection | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  #reads = 0;

  protected summary(selection: Selection): string {
    const news = `${plural(selection.added, 'neue Revision', 'neue Revisionen')} zu ${plural(selection.trips, 'Fahrt', 'Fahrten')}`;
    const known = selection.skipped > 0 ? `, ${selection.skipped} schon vorhanden` : '';
    return `${selection.name}: ${news}${known}.`;
  }

  protected async choose(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    // Without this, choosing the same file again would not fire a change event.
    input.value = '';
    if (!file) return;
    // A slower read of an earlier file must not replace what the user chose last.
    const read = ++this.#reads;
    this.selection.set(null);
    this.error.set(null);
    let next: Selection | null = null;
    let message: string | null = null;
    try {
      const revisions = parseDump(await file.arrayBuffer());
      next = { name: file.name, revisions, ...this.#store.previewImport(revisions) };
    } catch (error) {
      message =
        error instanceof DumpError
          ? describeDumpError(error)
          : 'Die Datei konnte nicht gelesen werden. Es wurde nichts importiert.';
      if (!(error instanceof DumpError)) console.error(error);
    }
    if (read !== this.#reads) return;
    this.selection.set(next);
    this.error.set(message);
    if (next)
      afterNextRender(() => this.preview()?.nativeElement.focus(), { injector: this.#injector });
  }

  protected async confirm(selection: Selection): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const { added } = await this.#store.importAll(selection.revisions);
      this.#notifier.show({
        text:
          added > 0
            ? `${plural(added, 'Revision', 'Revisionen')} importiert`
            : 'Diese Daten sind schon alle vorhanden.',
      });
      this.#close();
    } catch (error) {
      if (error instanceof DumpError) this.error.set(describeDumpError(error));
      else {
        console.error(error);
        this.error.set(
          'Das konnte nicht gespeichert werden. Es wurde nichts importiert. Versuch es bitte erneut.',
        );
      }
    } finally {
      this.busy.set(false);
    }
  }

  protected cancel(): void {
    if (!this.busy()) this.#close();
  }

  #close(): void {
    this.#reads++;
    this.selection.set(null);
    this.error.set(null);
    this.picker().nativeElement.focus();
  }
}
