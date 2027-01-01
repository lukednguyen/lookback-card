// Structural equality for the plain data the card hands to child elements.
export function sameData(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((v, i) => sameData(v, b[i]));
  if (a instanceof Set && b instanceof Set)
    return a.size === b.size && [...a].every((v) => b.has(v));
  if (isPlain(a) && isPlain(b)) {
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length &&
      keys.every(
        (k) =>
          Object.hasOwn(b, k) &&
          sameData(
            (a as Record<string, unknown>)[k],
            (b as Record<string, unknown>)[k],
          ),
      )
    );
  }
  return false;
}

function isPlain(v: unknown): v is object {
  return (
    typeof v === "object" &&
    v !== null &&
    Object.getPrototypeOf(v) === Object.prototype
  );
}

// Keeps the last reference while the content is the same, so the child does not re-render.
export class Stable {
  private readonly last = new Map<string, unknown>();

  keep<T>(key: string, value: T): T {
    if (this.last.has(key)) {
      const prev = this.last.get(key) as T;
      if (sameData(prev, value)) return prev;
    }
    this.last.set(key, value);
    return value;
  }
}
