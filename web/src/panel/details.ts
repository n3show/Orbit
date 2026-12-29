/** The fields of nodes.data that the panel edits. */
export const detailFields = ['description', 'date', 'url', 'phone'] as const;

export type Details = Record<(typeof detailFields)[number], string>;

type Data = Record<string, unknown>;

export function readDetails(data: Data): Details {
  const text = (value: unknown) => (typeof value === 'string' ? value : '');
  return {
    description: text(data.description),
    date: text(data.date),
    url: text(data.url),
    phone: text(data.phone),
  };
}

/**
 * Returns data with the fields that differ between before and after. All other
 * fields keep the value they have in data. An empty field is removed.
 */
export function applyDetails(data: Data, before: Details, after: Details): Data {
  const result = { ...data };
  for (const field of detailFields) {
    if (before[field] === after[field]) continue;
    if (after[field] === '') delete result[field];
    else result[field] = after[field];
  }
  return result;
}

/**
 * Returns the address if it is safe to use as a link, otherwise undefined.
 * Addresses such as javascript:... would run code in this page.
 */
export function webAddress(text: string): string | undefined {
  try {
    const url = new URL(text.trim());
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}
