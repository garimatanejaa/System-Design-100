import { describe, expect, it } from "vitest";
import { isFixture, visibleEntries } from "./data";

describe("fixture hiding", () => {
  it("treats n === 0 (q00-sample) as a fixture and keeps the rest in order", () => {
    const e = [{ n: 0, id: "q00-sample" }, { n: 1, id: "q01" }, { n: 2, id: "q02" }];
    expect(isFixture(e[0])).toBe(true);
    expect(isFixture(e[1])).toBe(false);
    expect(visibleEntries(e).map((x) => x.id)).toEqual(["q01", "q02"]);
  });
});
