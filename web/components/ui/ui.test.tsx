// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Button } from "./Button";
import { ProgressBar } from "./ProgressBar";
import { burst } from "../../lib/confetti";

const confettiFn = vi.fn();
vi.mock("canvas-confetti", () => ({ default: (...a: unknown[]) => confettiFn(...a) }));

afterEach(() => {
  cleanup();
  confettiFn.mockReset();
  vi.unstubAllGlobals();
});

describe("Button", () => {
  it("renders variant class and fires onClick", () => {
    const onClick = vi.fn();
    render(<Button variant="secondary" onClick={onClick}>Go</Button>);
    const b = screen.getByRole("button", { name: "Go" });
    expect(b.className).toContain("btn-secondary");
    fireEvent.click(b);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
  it("does not fire when disabled", () => {
    const onClick = vi.fn();
    render(<Button variant="primary" disabled onClick={onClick}>Go</Button>);
    fireEvent.click(screen.getByRole("button"));
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe("ProgressBar", () => {
  it("exposes aria-valuenow 50 for 0.5", () => {
    render(<ProgressBar value={0.5} label="Progress" />);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("50");
  });
  it("clamps values above 1 to 100", () => {
    render(<ProgressBar value={2} label="Progress" />);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("100");
  });
  it("treats NaN as 0", () => {
    render(<ProgressBar value={NaN} label="Progress" />);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("0");
  });
});

describe("burst", () => {
  it("fires confetti when motion allowed", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    burst("step");
    await vi.waitFor(() => expect(confettiFn).toHaveBeenCalled());
  });
  it("is a no-op under reduced motion", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    burst("snippet");
    await new Promise((r) => setTimeout(r, 20));
    expect(confettiFn).not.toHaveBeenCalled();
  });
  it("does not throw when the import rejects", async () => {
    vi.resetModules();
    vi.doMock("canvas-confetti", () => { throw new Error("nope"); });
    const { burst: b } = await import("../../lib/confetti");
    expect(() => b("question")).not.toThrow();
    await new Promise((r) => setTimeout(r, 20));
    vi.doUnmock("canvas-confetti");
  });
});
