/** Unread alerts newer than the last ones looked at, oldest first. The first look only remembers where it stood. */
export function missedAlerts<T extends { id?: string | number }>(items: T[], newest: number | null): { newest: number; missed: T[] } {
  const number = (item: T) => Number(item.id) || 0;
  return {
    newest: Math.max(newest ?? 0, ...items.map(number)),
    missed: newest == null ? [] : items.filter((item) => number(item) > newest).sort((a, b) => number(a) - number(b)),
  };
}
