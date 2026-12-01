import { CurrencyPipe } from '@angular/common';
import { Component, computed, input, linkedSignal, signal } from '@angular/core';
import { FormField, form, maxLength, required, submit, validate } from '@angular/forms/signals';
import { LIMITS, isIsoDate, type TripContent } from '@mmobiltracker/shared';
import { FARES, type Fare } from '../../../core/fares';
import { formatPriceInput, parsePrice } from '../../../core/price-input';
import { StopInput } from '../stop-input/stop-input';

@Component({
  imports: [CurrencyPipe, FormField, StopInput],
  selector: 'app-trip-form',
  styleUrl: './trip-form.scss',
  templateUrl: './trip-form.html',
})
export class TripForm {
  readonly initial = input.required<TripContent>();
  readonly submitLabel = input.required<string>();
  /** Must only resolve once the trip is durably stored. */
  readonly save = input.required<(content: TripContent) => Promise<void>>();

  protected readonly fares = FARES;
  protected readonly saveFailed = signal(false);

  readonly #start = computed(() => {
    const { from, to, date, priceCents, comment } = this.initial();
    return {
      from: { name: from.name, city: from.city ?? '' },
      to: { name: to.name, city: to.city ?? '' },
      date,
      price: priceCents === null ? '' : formatPriceInput(priceCents),
      comment: comment ?? '',
    };
  });
  readonly #model = linkedSignal(() => this.#start());

  protected readonly tripForm = form(this.#model, (path) => {
    for (const stop of [path.from, path.to]) {
      required(stop.name, { message: 'Gib eine Haltestelle ein.' });
      validate(stop.name, ({ value }) =>
        value() !== '' && value().trim() === ''
          ? { kind: 'blank', message: 'Gib eine Haltestelle ein.' }
          : undefined,
      );
      for (const text of [stop.name, stop.city]) {
        maxLength(text, LIMITS.text, { message: `Gib höchstens ${LIMITS.text} Zeichen ein.` });
      }
    }
    validate(path.date, ({ value }) =>
      isIsoDate(value()) ? undefined : { kind: 'invalidDate', message: 'Gib ein gültiges Datum ein.' },
    );
    validate(path.price, ({ value }) =>
      parsePrice(value()) === undefined
        ? { kind: 'invalidPrice', message: 'Gib einen Preis wie 3,80 ein oder lass das Feld leer.' }
        : undefined,
    );
    maxLength(path.comment, LIMITS.comment, {
      message: `Der Kommentar darf höchstens ${LIMITS.comment} Zeichen lang sein.`,
    });
  });

  readonly changed = computed(
    () => JSON.stringify(this.#model()) !== JSON.stringify(this.#start()),
  );

  protected swap(): void {
    this.#model.update((value) => ({ ...value, from: value.to, to: value.from }));
  }

  protected setFare(fare: Fare): void {
    this.#model.update((value) => ({ ...value, price: formatPriceInput(fare.priceCents) }));
  }

  protected async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.tripForm().submitting()) return;
    this.saveFailed.set(false);
    await submit(this.tripForm, {
      action: async () => {
        const { from, to, date, price, comment } = this.#model();
        try {
          await this.save()({
            from: { name: from.name.trim(), city: from.city.trim() || null },
            to: { name: to.name.trim(), city: to.city.trim() || null },
            date,
            priceCents: parsePrice(price) ?? null,
            comment: comment.trim() || null,
          });
        } catch (error) {
          console.error(error);
          this.saveFailed.set(true);
        }
        return undefined;
      },
      onInvalid: () => this.tripForm().errorSummary()[0]?.fieldTree().focusBoundControl(),
    });
  }
}
