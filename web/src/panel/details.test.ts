import { expect, test } from 'vitest';

import { applyDetails, readDetails, webAddress } from './details';

test('reads missing and unexpected values as empty', () => {
  expect(readDetails({ description: 'a', date: 5, phone: null })).toEqual({
    description: 'a',
    date: '',
    url: '',
    phone: '',
  });
});

test('changes only the edited fields and keeps everything else', () => {
  const before = readDetails({ description: 'old', phone: '1' });
  const after = { ...before, description: 'new', phone: '', date: '2026-12-29' };
  // Another tab added a field and changed the url in the meantime.
  const stored = { description: 'old', phone: '1', url: 'https://example.com', rating: 5 };

  expect(applyDetails(stored, before, after)).toEqual({
    description: 'new',
    date: '2026-12-29',
    url: 'https://example.com',
    rating: 5,
  });
  expect(stored.description).toBe('old');
});

test.each([
  ['https://example.com/a?b=1', 'https://example.com/a?b=1'],
  [' http://example.com ', 'http://example.com/'],
  ['example.com', undefined],
  ['', undefined],
  ['javascript:alert(1)', undefined],
  [' JavaScript:alert(1)', undefined],
  ['data:text/html,x', undefined],
  ['file:///etc/passwd', undefined],
])('webAddress(%j) is %j', (text, want) => {
  expect(webAddress(text)).toBe(want);
});
