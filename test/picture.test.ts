import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  downloadPicture,
  jpegComplete,
  PictureQueue,
  releasePicture,
  STALL_MS,
} from "../src/events/picture";

const JPEG = new Uint8Array([0xff, 0xd8, 1, 2, 3, 4, 0xff, 0xd9]);
const JPEG_HEAD = new Uint8Array([0xff, 0xd8, 1, 2, 3, 4]);

describe("jpegComplete", () => {
  it("accepts a picture that ends in FF D9", () => {
    expect(jpegComplete(JPEG)).toBe(true);
  });

  it("accepts zero bytes after the end", () => {
    expect(jpegComplete(new Uint8Array([...JPEG, 0, 0]))).toBe(true);
  });

  it("rejects a picture that stops before its end", () => {
    expect(jpegComplete(JPEG_HEAD)).toBe(false);
  });

  it("rejects data that does not start as a JPEG, and empty data", () => {
    expect(jpegComplete(new Uint8Array([0x00, 0xd8, 1, 0xff, 0xd9]))).toBe(
      false,
    );
    expect(jpegComplete(new Uint8Array([]))).toBe(false);
  });
});

// A fetch that answers with `body` and the given type, respecting the caller's abort signal.
function stubFetch(
  body: () => ReadableStream<Uint8Array<ArrayBuffer>> | Uint8Array<ArrayBuffer>,
  type: string,
  status = 200,
): void {
  vi.stubGlobal("fetch", (_url: string): Promise<Response> => {
    const b = body();
    const res = new Response(b, {
      status,
      headers: { "content-type": type },
    });
    return Promise.resolve(res);
  });
}

describe("downloadPicture outcomes", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("gives an object URL for a whole JPEG", async () => {
    stubFetch(() => JPEG, "image/jpeg");
    const url = await downloadPicture(
      "http://x/a.jpg",
      new AbortController().signal,
    );
    expect(url.startsWith("blob:")).toBe(true);
    releasePicture(url);
  });

  it("rejects a JPEG that stops before its end", async () => {
    stubFetch(() => JPEG_HEAD, "image/jpeg");
    await expect(
      downloadPicture("http://x/a.jpg", new AbortController().signal),
    ).rejects.toMatchObject({ reason: "truncated" });
  });

  it("rejects an HTTP error, an empty body and a type that is not an image", async () => {
    stubFetch(() => JPEG, "image/jpeg", 500);
    await expect(
      downloadPicture("http://x/a", new AbortController().signal),
    ).rejects.toMatchObject({ reason: "http" });
    stubFetch(() => new Uint8Array([]), "image/jpeg");
    await expect(
      downloadPicture("http://x/a", new AbortController().signal),
    ).rejects.toMatchObject({ reason: "empty" });
    stubFetch(() => JPEG, "text/html");
    await expect(
      downloadPicture("http://x/a", new AbortController().signal),
    ).rejects.toMatchObject({ reason: "type" });
  });
});

describe("downloadPicture: a stall is not a slow download", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  // A stream that sends its bytes in `parts` pieces, `gapMs` apart, and stops when `parts` ends.
  function slowStream(
    chunks: Uint8Array<ArrayBuffer>[],
    gapMs: number,
    signal: AbortSignal,
    closeAtEnd = true,
  ): ReadableStream<Uint8Array<ArrayBuffer>> {
    let ctrl: ReadableStreamDefaultController<Uint8Array<ArrayBuffer>> | null =
      null;
    let i = 0;
    const send = (): void => {
      const chunk = chunks[i++];
      if (chunk) {
        ctrl?.enqueue(chunk);
        setTimeout(send, gapMs);
      } else if (closeAtEnd) ctrl?.close();
    };
    signal.addEventListener("abort", () => ctrl?.error(signal.reason), {
      once: true,
    });
    return new ReadableStream<Uint8Array<ArrayBuffer>>({
      start(c) {
        ctrl = c;
        setTimeout(send, gapMs);
      },
    });
  }

  it("lets a slow download that keeps moving finish", async () => {
    vi.stubGlobal("fetch", (_url: string, init?: RequestInit) => {
      const signal = init?.signal ?? new AbortController().signal;
      const body = slowStream(
        [
          JPEG_HEAD.slice(0, 2),
          JPEG_HEAD.slice(2),
          new Uint8Array([0xff, 0xd9]),
        ],
        STALL_MS - 2_000,
        signal,
      );
      return Promise.resolve(
        new Response(body, { headers: { "content-type": "image/jpeg" } }),
      );
    });
    const done = downloadPicture(
      "http://x/a.jpg",
      new AbortController().signal,
    ).then(
      (url) => ({ ok: true, url }),
      (err: unknown) => ({ ok: false, err }),
    );
    await vi.advanceTimersByTimeAsync(STALL_MS * 3);
    const out = await done;
    expect(out.ok).toBe(true);
  });

  it("cuts a download with no byte for 8 s, as a stall", async () => {
    vi.stubGlobal("fetch", (_url: string, init?: RequestInit) => {
      const signal = init?.signal ?? new AbortController().signal;
      // One chunk, then silence: the next chunk never comes.
      const body = slowStream([JPEG_HEAD], 0, signal, false);
      return Promise.resolve(
        new Response(body, { headers: { "content-type": "image/jpeg" } }),
      );
    });
    const done = downloadPicture(
      "http://x/a.jpg",
      new AbortController().signal,
    ).then(
      () => "ok",
      (err: unknown) =>
        err instanceof Error && "reason" in err ? String(err.reason) : "other",
    );
    await vi.advanceTimersByTimeAsync(STALL_MS + 100);
    expect(await done).toBe("stall");
  });
});

describe("PictureQueue", () => {
  let pending: (() => void)[];
  let calls: string[];

  beforeEach(() => {
    pending = [];
    calls = [];
    vi.stubGlobal("fetch", (url: string) => {
      calls.push(url);
      return new Promise<Response>((ok) => {
        pending.push(() =>
          ok(new Response(JPEG, { headers: { "content-type": "image/jpeg" } })),
        );
      });
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
  const job = (n: number, view: boolean) => ({
    key: `k${n}`,
    url: `http://x/${n}.jpg`,
    gone: new AbortController().signal,
    near: () => true,
    inView: () => view,
  });

  it("runs at most four downloads at once", async () => {
    const q = new PictureQueue();
    for (let n = 0; n < 6; n++) void q.load(job(n, false));
    await tick();
    expect(calls).toHaveLength(4);
  });

  it("starts a tile in view before the tiles only near", async () => {
    const q = new PictureQueue();
    for (let n = 0; n < 5; n++) void q.load(job(n, false));
    void q.load(job(5, true));
    await tick();
    pending[0]?.();
    await tick();
    expect(calls[4]).toBe("http://x/5.jpg");
  });

  it("gives up its place when the tile leaves the near zone before its turn", async () => {
    const q = new PictureQueue();
    for (let n = 0; n < 4; n++) void q.load(job(n, false));
    let near = true;
    const leaving = { ...job(4, false), near: () => near };
    const left = q.load(leaving).then(
      () => "ok",
      (err: unknown) =>
        err instanceof Error && "reason" in err ? String(err.reason) : "other",
    );
    near = false;
    pending[0]?.();
    await tick();
    expect(await left).toBe("left");
    expect(calls).toHaveLength(4);
  });
});

describe("releasePicture", () => {
  it("revokes an object URL and leaves other links alone", () => {
    const revoke = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => undefined);
    releasePicture("blob:abc");
    releasePicture("http://x/a.jpg");
    releasePicture(null);
    expect(revoke).toHaveBeenCalledTimes(1);
    expect(revoke).toHaveBeenCalledWith("blob:abc");
    revoke.mockRestore();
  });
});
