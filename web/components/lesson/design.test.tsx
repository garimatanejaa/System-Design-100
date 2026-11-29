// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import meta from "../../../server/testdata/content/q00-sample/meta.json";
import type { Design } from "../../lib/data";
import { SchemaStep } from "./SchemaStep";
import { PatternCards } from "./PatternCards";
import { ArchitectureDiagram } from "./ArchitectureDiagram";
import { DesignStep } from "./DesignStep";

const design = (meta as unknown as { design: Design }).design;

function mockReduced(reduce: boolean) {
  vi.stubGlobal("matchMedia", (q: string) => ({
    matches: reduce && q.includes("reduce"), media: q, addEventListener() {}, removeEventListener() {},
    addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false,
  }));
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("SchemaStep", () => {
  it("renders tables, key badges, relations, storage note, and expands enums", () => {
    render(<SchemaStep design={design} />);
    for (const t of design.schema.tables) expect(screen.getAllByText(t.name).length).toBeGreaterThan(0);
    expect(screen.getAllByText("PK").length).toBeGreaterThan(0);
    expect(screen.getByText(/rolled up by recipient/)).toBeTruthy();
    expect(screen.getByText(/shard by recipient/)).toBeTruthy();
    expect(screen.queryByText("Greeting persisted in history")).toBeNull();
    const chip = screen.getByRole("button", { name: /GreetingStatus/ });
    expect(chip.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(chip);
    expect(chip.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Greeting persisted in history")).toBeTruthy();
  });
});

describe("PatternCards", () => {
  const patterns = [{ name: "Strategy", kind: "behavioral" as const, where: "Greeter, Formatter", why: "Swap formats", alternative: "if/else chain" }];
  it("exposes the back to assistive tech when flipped, with a stable name", () => {
    render(<PatternCards patterns={patterns} />);
    const b = screen.getByRole("button", { name: /Strategy/ });
    const name = b.textContent;
    expect(b.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("region", { name: /Strategy details/ })).toBeNull();
    fireEvent.click(b);
    expect(b.getAttribute("aria-expanded")).toBe("true");
    expect(b.textContent).toBe(name);
    const region = screen.getByRole("region", { name: /Strategy details/ });
    expect(region.textContent).toContain("Swap formats");
    expect(region.textContent).toContain("if/else chain");
    expect(region.closest("[aria-hidden='true']")).toBeNull();
  });
  it("toggles exactly once for Enter and for Space (native button semantics)", async () => {
    const user = userEvent.setup();
    render(<PatternCards patterns={patterns} />);
    const b = screen.getByRole("button", { name: /Strategy/ });
    b.focus();
    await user.keyboard("{Enter}");
    expect(b.getAttribute("aria-expanded")).toBe("true");
    await user.keyboard("{Enter}");
    expect(b.getAttribute("aria-expanded")).toBe("false");
    await user.keyboard(" ");
    expect(b.getAttribute("aria-expanded")).toBe("true");
  });
  it("moves focus to the back button on flip and returns it to the front", () => {
    render(<PatternCards patterns={patterns} />);
    const front = screen.getByRole("button", { name: /Strategy/ });
    fireEvent.click(front);
    const back = screen.getByRole("button", { name: /Back to Strategy/ });
    expect(document.activeElement).toBe(back);
    fireEvent.click(back);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /Strategy/ }));
  });
});

describe("ArchitectureDiagram", () => {
  it("renders an accessible svg and steps through a flow", () => {
    mockReduced(false);
    const { container } = render(<ArchitectureDiagram architecture={design.architecture} />);
    expect(container.querySelector("svg title")).toBeTruthy();
    expect(container.querySelector("svg desc")).toBeTruthy();
    const flow = design.architecture.flows[0];
    fireEvent.click(screen.getByRole("button", { name: flow.name }));
    expect(screen.getByText(flow.steps[0].text)).toBeTruthy();
    expect(container.querySelector(".flow-dot")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /next/i }));
    expect(screen.getByText(flow.steps[1].text)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /prev/i }));
    expect(screen.getByText(flow.steps[0].text)).toBeTruthy();
  });
  it("renders a static numbered list under reduced motion", () => {
    mockReduced(true);
    const { container } = render(<ArchitectureDiagram architecture={design.architecture} />);
    fireEvent.click(screen.getByRole("button", { name: design.architecture.flows[0].name }));
    expect(container.querySelector("ol")).toBeTruthy();
    expect(container.querySelector(".flow-dot")).toBeNull();
    expect(container.querySelectorAll("ol li").length).toBe(design.architecture.flows[0].steps.length);
    expect(container.querySelector("[data-active-edge='true']")).toBeTruthy();
  });
});

describe("DesignStep", () => {
  it("shows overview, diagram and patterns", () => {
    mockReduced(false);
    const { container } = render(<DesignStep design={design} />);
    expect(screen.getByText(/A caller asks the Greeter/)).toBeTruthy();
    expect(container.querySelector("svg")).toBeTruthy();
  });
});

describe("ArchitectureDiagram sizing", () => {
  it("viewBox covers every node box and the svg width equals the viewBox", () => {
    mockReduced(false);
    const { container } = render(<ArchitectureDiagram architecture={design.architecture} />);
    const svg = container.querySelector("svg")!;
    const [, , vw, vh] = svg.getAttribute("viewBox")!.split(" ").map(Number);
    expect(Number(svg.getAttribute("width"))).toBe(vw);
    expect(Number(svg.getAttribute("height"))).toBe(vh);
    const rects = Array.from(container.querySelectorAll("rect.arch-node"));
    expect(rects.length).toBe(design.architecture.nodes.length);
    for (const r of rects) {
      expect(Number(r.getAttribute("x")) + Number(r.getAttribute("width"))).toBeLessThanOrEqual(vw);
      expect(Number(r.getAttribute("y")) + Number(r.getAttribute("height"))).toBeLessThanOrEqual(vh);
    }
  });
});
