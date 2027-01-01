// Day button label: dd/mm/yyyy of the local day that starts at `start` (seconds).
export function dayLabel(start: number): string {
  const d = new Date(start * 1000);
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

export interface DayCell {
  // Local midnight of the day, in seconds.
  start: number;
  date: number;
  enabled: boolean;
}

// Weeks start on Monday. Blank cells are null; each row has 7 cells.
export function monthCells(
  year: number,
  month: number,
  recorded: Set<number>,
): (DayCell | null)[] {
  const lead = (new Date(year, month, 1).getDay() + 6) % 7;
  const count = new Date(year, month + 1, 0).getDate();
  const cells: (DayCell | null)[] = Array.from({ length: lead }, () => null);
  for (let date = 1; date <= count; date++) {
    const start = new Date(year, month, date).getTime() / 1000;
    cells.push({ start, date, enabled: recorded.has(start) });
  }
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

// Whether a recorded day lies in a month before or after the shown one (year * 12 + month).
export function monthEdges(
  days: number[],
  year: number,
  month: number,
): { before: boolean; after: boolean } {
  const months = days.map((d) => {
    const x = new Date(d * 1000);
    return x.getFullYear() * 12 + x.getMonth();
  });
  const shown = year * 12 + month;
  return {
    before: months.some((m) => m < shown),
    after: months.some((m) => m > shown),
  };
}

// The nearest day with recordings before or after `current` (a day start), or null.
export function adjacentDay(
  days: number[],
  current: number,
  dir: -1 | 1,
): number | null {
  const sorted = [...days].sort((a, b) => a - b);
  if (dir < 0) {
    let before: number | null = null;
    for (const d of sorted) if (d < current) before = d;
    return before;
  }
  return sorted.find((d) => d > current) ?? null;
}
