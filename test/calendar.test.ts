import { describe, expect, it } from "vitest";
import { dayStart } from "../src/recordings/pieces";
import {
  adjacentDay,
  dayLabel,
  monthCells,
  monthEdges,
} from "../src/ui/calendar";

describe("monthCells", () => {
  it("starts on Monday and marks only recorded days as enabled", () => {
    // December 2026 starts on a Tuesday, so one blank cell comes first.
    const day28 = Date.parse("2026-12-28T00:00:00") / 1000;
    const cells = monthCells(2026, 11, new Set([day28]));
    expect(cells[0]).toBeNull();
    expect(cells[1]?.date).toBe(1);
    expect(cells.length % 7).toBe(0);
    const enabled = cells.filter((c) => c?.enabled);
    expect(enabled).toEqual([{ start: day28, date: 28, enabled: true }]);
  });
});

describe("adjacentDay", () => {
  it("finds the nearest recorded day each way, or null", () => {
    const d = (s: string) => dayStart(Date.parse(`${s}T12:00:00`) / 1000);
    const days = [d("2026-12-26"), d("2026-12-28")];
    expect(adjacentDay(days, d("2026-12-28"), -1)).toBe(d("2026-12-26"));
    expect(adjacentDay(days, d("2026-12-26"), 1)).toBe(d("2026-12-28"));
    expect(adjacentDay(days, d("2026-12-28"), 1)).toBeNull();
    expect(adjacentDay(days, d("2026-12-26"), -1)).toBeNull();
  });
});

describe("dayLabel", () => {
  it("formats the local day as dd/mm/yyyy with a padded day and month", () => {
    const start = new Date(2026, 0, 5).getTime() / 1000;
    expect(dayLabel(start)).toBe("05/01/2026");
  });

  it("keeps two-digit days and months", () => {
    const start = new Date(2026, 11, 29).getTime() / 1000;
    expect(dayLabel(start)).toBe("29/12/2026");
  });
});

describe("monthEdges", () => {
  it("says whether recordings lie in an earlier or a later month", () => {
    const d = (s: string) => dayStart(Date.parse(`${s}T12:00:00`) / 1000);
    const days = [d("2026-11-30"), d("2026-12-28")];
    expect(monthEdges(days, 2026, 11)).toEqual({ before: true, after: false });
    expect(monthEdges(days, 2026, 10)).toEqual({ before: false, after: true });
    expect(monthEdges([], 2026, 11)).toEqual({ before: false, after: false });
  });
});
