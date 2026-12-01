import { Combobox, ComboboxPopup, ComboboxWidget } from '@angular/aria/combobox';
import {
  Component,
  ElementRef,
  computed,
  input,
  model,
  output,
  signal,
  viewChild,
} from '@angular/core';
import type { FormValueControl, ValidationError } from '@angular/forms/signals';
import type { Suggestion } from '../../core/trip-queries';

/**
 * Free text with suggestions. Nothing is preselected, so Enter keeps what was typed unless
 * a suggestion was chosen with the arrow keys. That is why this does not use ngListbox,
 * which always activates its first option.
 */
@Component({
  imports: [Combobox, ComboboxPopup, ComboboxWidget],
  selector: 'app-autocomplete',
  styleUrl: './autocomplete.scss',
  templateUrl: './autocomplete.html',
})
export class Autocomplete implements FormValueControl<string> {
  readonly value = model('');
  readonly required = input(false);
  readonly touched = input(false);
  readonly invalid = input(false);
  readonly errors = input<readonly ValidationError.WithOptionalFieldTree[]>([]);
  readonly touch = output<void>();

  readonly label = input.required<string>();
  readonly inputId = input.required<string>();
  readonly enterKeyHint = input('next');
  /** Edge of the input the suggestions are aligned with. They may be wider than it. */
  readonly popupAlign = input<'start' | 'end'>('start');
  readonly search = input.required<(query: string) => Suggestion[]>();
  readonly picked = output<Suggestion>();

  protected readonly inputElement = viewChild.required<ElementRef<HTMLInputElement>>('input');
  protected readonly combobox = viewChild.required(Combobox);

  protected readonly open = signal(false);
  protected readonly activeIndex = signal(-1);
  protected readonly options = computed(() => this.search()(this.value()));
  protected readonly showError = computed(() => this.touched() && this.invalid());
  protected readonly activeId = computed(() =>
    this.activeIndex() < 0 ? undefined : this.optionId(this.activeIndex()),
  );

  focus(options?: FocusOptions): void {
    this.inputElement().nativeElement.focus(options);
  }

  protected optionId(index: number): string {
    return `${this.inputId()}-option-${index}`;
  }

  protected onValueChange(value: string): void {
    this.value.set(value);
    this.activeIndex.set(-1);
    this.#closeIfEmpty();
  }

  protected onExpandedChange(expanded: boolean): void {
    this.open.set(expanded);
    this.activeIndex.set(-1);
    if (expanded) this.#closeIfEmpty();
  }

  /** Receives the keys that ngCombobox relays from the input. */
  protected onListKey(event: KeyboardEvent): void {
    const count = this.options().length;
    const active = this.activeIndex();
    switch (event.key) {
      case 'ArrowDown':
        return this.activeIndex.set(active + 1 < count ? active + 1 : 0);
      case 'ArrowUp':
        return this.activeIndex.set(active > 0 ? active - 1 : count - 1);
      case 'Enter': {
        const option = this.options()[active];
        if (option) this.pick(option);
        else this.#close();
      }
    }
  }

  protected pick(option: Suggestion): void {
    this.value.set(option.label);
    this.#close();
    this.picked.emit(option);
  }

  #closeIfEmpty(): void {
    if (this.options().length === 0) this.#close();
  }

  #close(): void {
    this.combobox().expanded.set(false);
  }
}
