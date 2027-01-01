import type { Page } from "@playwright/test";

// Throws when a raw tap or click at the point would land outside the viewport.
export async function checkedInViewport(
  page: Page,
  x: number,
  y: number,
  what: string,
): Promise<[number, number]> {
  const vp = page.viewportSize();
  if (vp && (x < 0 || y < 0 || x > vp.width || y > vp.height))
    throw new Error(
      `point of ${what} at ${x}, ${y} is outside the ${vp.width} x ${vp.height} viewport`,
    );
  return [x, y];
}
