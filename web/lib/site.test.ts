import { describe, expect, it } from "vitest";
import { playbookUrl } from "./site";

describe("playbookUrl", () => {
  it("derives owner from a github.io host", () => {
    expect(playbookUrl("alice.github.io")).toBe(
      "https://github.com/alice/System-Design-100/blob/main/System%20Design%20Interview%20Playbook%20100%20Questions%20(HLD%20%2B%20LLD).md",
    );
  });
  it("falls back to a repo search when owner is unknown", () => {
    expect(playbookUrl("localhost")).toContain("github.com/search");
  });
});
