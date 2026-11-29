import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiBase, clearApiCache, fetchIndex, fetchProblem } from "./api";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const entry = { id: "q01-a", n: 1, title: "A", category: "C", snippetCount: 1, conceptCount: 1, hasDesign: false };
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  clearApiCache();
  fetchMock = vi.fn();
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  vi.stubEnv("NEXT_PUBLIC_API_URL", "http://api.test/");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("apiBase", () => {
  it("trims trailing slashes", () => {
    expect(apiBase()).toBe("http://api.test");
    vi.stubEnv("NEXT_PUBLIC_API_URL", "http://api.test///");
    expect(apiBase()).toBe("http://api.test");
  });
  it("is empty (same-origin) when unset", () => {
    vi.stubEnv("NEXT_PUBLIC_API_URL", "");
    expect(apiBase()).toBe("");
  });
});

describe("fetchIndex", () => {
  it("returns the entries from /api/questions", async () => {
    fetchMock.mockResolvedValue(json([entry]));
    expect(await fetchIndex()).toEqual([entry]);
    expect(fetchMock.mock.calls[0][0]).toBe("http://api.test/api/questions");
  });
  it("caches a success and does not cache a failure", async () => {
    fetchMock.mockResolvedValueOnce(json({}, 500)).mockResolvedValueOnce(json([entry]));
    await expect(fetchIndex()).rejects.toBeInstanceOf(ApiError);
    await fetchIndex();
    await fetchIndex();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("fetchProblem", () => {
  it("returns the problem and caches it per id", async () => {
    fetchMock.mockResolvedValue(json({ id: "q01-a", title: "A" }));
    expect((await fetchProblem("q01-a"))?.title).toBe("A");
    await fetchProblem("q01-a");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("http://api.test/api/questions/q01-a");
  });
  it("returns null on 404", async () => {
    fetchMock.mockResolvedValue(json({ error: "not found" }, 404));
    expect(await fetchProblem("nope")).toBeNull();
  });
  it("throws ApiError on network failure", async () => {
    fetchMock.mockRejectedValue(new TypeError("failed to fetch"));
    await expect(fetchProblem("x")).rejects.toBeInstanceOf(ApiError);
  });
  it("throws ApiError on invalid JSON", async () => {
    fetchMock.mockResolvedValue(new Response("<html>", { status: 200 }));
    await expect(fetchProblem("x")).rejects.toBeInstanceOf(ApiError);
  });
  it("throws ApiError on 500", async () => {
    fetchMock.mockResolvedValue(json({ error: "boom" }, 500));
    await expect(fetchProblem("x")).rejects.toMatchObject({ name: "ApiError", status: 500 });
  });
  it("aborts after 10 seconds", async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(
      (_u: string, init: RequestInit) =>
        new Promise((_res, rej) => init.signal!.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError")))),
    );
    const p = fetchProblem("slow");
    const assertion = expect(p).rejects.toMatchObject({ name: "ApiError", message: "Request timed out" });
    await vi.advanceTimersByTimeAsync(10_000);
    await assertion;
  });
});
