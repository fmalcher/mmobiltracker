import { formatPriceInput, parsePrice } from './price-input';

describe('price input', () => {
  it.each([
    ['3,80', 380],
    ['2.5', 250],
    ['3', 300],
    [' 3,80 € ', 380],
    ['0,29', 29],
    ['', null],
    ['abc', undefined],
    ['-1', undefined],
    ['1,234', undefined],
  ])('parses %j', (text, cents) => expect(parsePrice(text)).toBe(cents));
  it('formats', () => expect(formatPriceInput(205)).toBe('2,05'));
});
