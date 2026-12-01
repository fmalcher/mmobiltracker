import {
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  canonicalJson,
  toLocalIsoDate,
  type TripContent,
  type TripRevision,
} from '@mmobiltracker/shared';
import { EditLock } from '../../../core/edit-lock';
import { Notifier } from '../../../core/notifier';
import { DEFAULT_CITY } from '../../../core/trip-queries';
import { EDIT_DAYS } from '../../../core/trip-lock';
import { TripStore } from '../../../core/trip-store';
import { TripConflict } from '../trip-conflict/trip-conflict';
import { TripDetails } from '../trip-details/trip-details';
import { TripForm } from '../trip-form/trip-form';

@Component({
  imports: [RouterLink, TripConflict, TripDetails, TripForm],
  selector: 'app-trip-editor-page',
  styleUrl: './trip-editor-page.scss',
  templateUrl: './trip-editor-page.html',
})
export class TripEditorPage {
  readonly #store = inject(TripStore);
  readonly #router = inject(Router);
  readonly #notifier = inject(Notifier);
  readonly #editLock = inject(EditLock);
  protected readonly tripForm = viewChild(TripForm);
  #done = false;

  readonly id = input<string>();
  readonly returnOf = input<string>();

  /**
   * The trip as it was when the page was opened. Deliberately not updated by a sync that
   * happens meanwhile, see `reviseTrip`.
   */
  protected readonly trip = linkedSignal(() => {
    const id = this.id();
    return id ? untracked(() => this.#store.trip(id)) : undefined;
  });

  /** Decided when the page is opened, so that input is never lost while the form is open. */
  protected readonly locked = computed(() => {
    const trip = this.trip();
    return trip !== undefined && untracked(() => this.#editLock.applies(trip));
  });
  protected readonly editDays = EDIT_DAYS;

  protected readonly draft = linkedSignal<TripContent>(() => {
    const returnOf = this.returnOf();
    const origin = returnOf ? untracked(() => this.#store.trip(returnOf)) : undefined;
    const empty = { name: '', city: DEFAULT_CITY };
    const { from, to } = origin?.readable ? origin.current : { from: empty, to: empty };
    return {
      from: to,
      to: from,
      date: toLocalIsoDate(new Date()),
      priceCents: null,
      comment: null,
    };
  });

  protected readonly create = async (content: TripContent) => {
    await this.#store.create(content);
    await this.#leave('Fahrt gespeichert');
  };

  protected readonly edit = async (content: TripContent) => {
    const trip = this.trip();
    if (!trip) return;
    const { from, to, date, priceCents, comment } = trip.current;
    const before = { from: pickStop(from), to: pickStop(to), date, priceCents, comment };
    if (canonicalJson(before) !== canonicalJson(content)) {
      await this.#store.revise(trip.current, trip.heads, content);
    }
    await this.#leave('Änderung gespeichert');
  };

  canLeave(): boolean {
    if (this.#done || !this.tripForm()?.changed()) return true;
    return confirm('Deine Eingaben sind noch nicht gespeichert. Möchtest du sie verwerfen?');
  }

  protected async choose(version: TripRevision): Promise<void> {
    const trip = this.trip();
    if (!trip) return;
    if (await this.#attempt(() => this.#store.revise(version, trip.heads, {}))) {
      await this.#leave('Version übernommen');
    }
  }

  protected async remove(): Promise<void> {
    const trip = this.trip();
    if (!trip || !confirm('Möchtest du diese Fahrt löschen?')) return;
    let deleted: TripRevision | undefined;
    const ok = await this.#attempt(async () => {
      deleted = await this.#store.revise(trip.current, trip.heads, { deleted: true });
    });
    if (!ok || !deleted) return;
    const revision = deleted;
    await this.#leave('Fahrt gelöscht', () => {
      void this.#attempt(() => this.#store.revise(revision, [revision], { deleted: false })).then(
        (restored) => {
          if (restored) this.#notifier.show({ text: 'Fahrt wiederhergestellt' });
        },
      );
    });
  }

  async #attempt(work: () => Promise<unknown>): Promise<boolean> {
    try {
      await work();
      return true;
    } catch (error) {
      console.error(error);
      this.#notifier.show({
        text: 'Das konnte nicht gespeichert werden. Versuch es bitte erneut.',
      });
      return false;
    }
  }

  async #leave(text: string, undo?: () => void): Promise<void> {
    this.#done = true;
    await this.#router.navigateByUrl('/trips');
    this.#notifier.show({ text, ...(undo && { action: { label: 'Rückgängig', run: undo } }) });
  }
}

const pickStop = ({ name, city }: { name: string; city: string }) => ({ name, city });
