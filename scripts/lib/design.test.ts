import { describe, it, expect } from "vitest";
import { javaTypeNames, validateDesign } from "./design";

const sources = {
  "A.java": `package x;\npublic class Greeter { enum Mode { A, B } static class Inner {} }\ninterface Sink {}\nrecord Point(int x) {}\n`,
};

function good(): any {
  return {
    overview: "It works end to end.",
    schema: {
      tables: [
        { name: "orders", purpose: "p", columns: [{ name: "id", type: "bigint", key: "pk" }, { name: "status", type: "text" }] },
        { name: "items", purpose: "p", columns: [{ name: "order_id", type: "bigint", key: "fk", note: "n" }] },
      ],
      relations: [{ from: "orders", to: "items", kind: "1-n", label: "has" }],
      enums: [
        { name: "OrderStatus", usedBy: "orders.status", values: [{ name: "NEW", meaning: "m" }] },
        { name: "Mode", usedBy: "Greeter", values: [{ name: "A", meaning: "m" }] },
      ],
      storageNote: "SQL",
    },
    architecture: {
      nodes: [
        { id: "c", label: "Client", kind: "client" },
        { id: "s", label: "Svc", kind: "service" },
        { id: "d", label: "DB", kind: "store", note: "n" },
      ],
      edges: [{ from: "c", to: "s", label: "http" }, { from: "s", to: "d" }],
      flows: [{ name: "f", steps: [{ from: "c", to: "s", text: "t" }] }],
    },
    patterns: [
      { name: "P1", kind: "creational", where: "Greeter, Sink", why: "w" },
      { name: "P2", kind: "behavioral", where: "Inner", why: "w", alternative: "a" },
    ],
  };
}
const msgs = (d: unknown) => validateDesign(d, sources).join("\n");

describe("javaTypeNames", () => {
  it("finds nested enum, record, interface and ignores comments/strings", () => {
    const n = javaTypeNames({
      "B.java": `// class Fake {}\n/* enum Ghost {} */\nclass Real { String s = "class Str {}"; enum Deep { X } interface I {} record R(int a) {} }`,
    });
    expect([...n].sort()).toEqual(["Deep", "I", "R", "Real"]);
  });
});

describe("validateDesign", () => {
  it("accepts a valid design", () => expect(validateDesign(good(), sources)).toEqual([]));
  it("never throws on garbage", () => {
    for (const g of [null, undefined, 5, "x", [], {}, { schema: 1, architecture: [], patterns: "x" }]) {
      expect(validateDesign(g, sources).length).toBeGreaterThan(0);
    }
  });
  it("rejects Java-class enum with no enum in sources", () => {
    const d = good(); d.schema.enums[1] = { name: "Missing", usedBy: "Greeter", values: [{ name: "A", meaning: "m" }] };
    expect(msgs(d)).toContain("Missing");
  });
  it("rejects enum usedBy undeclared table", () => {
    const d = good(); d.schema.enums[0].usedBy = "nope.status";
    expect(msgs(d)).toContain("nope");
  });
  it("rejects enum usedBy undeclared column", () => {
    const d = good(); d.schema.enums[0].usedBy = "orders.ghost";
    expect(msgs(d)).toContain("ghost");
  });
  it("rejects pattern where class absent", () => {
    const d = good(); d.patterns[0].where = "Greeter, Nowhere";
    expect(msgs(d)).toContain("Nowhere");
  });
  it("accepts nested class in where", () => {
    expect(validateDesign(good(), sources)).toEqual([]);
  });
  it("rejects relation endpoint not a table", () => {
    const d = good(); d.schema.relations[0].to = "zzz";
    expect(msgs(d)).toContain("zzz");
  });
  it("rejects edge endpoint not a node", () => {
    const d = good(); d.architecture.edges[0].to = "qqq";
    expect(msgs(d)).toContain("qqq");
  });
  it("rejects flow step from/to not a node", () => {
    const d = good(); d.architecture.flows[0].steps[0].to = "www";
    expect(msgs(d)).toContain("www");
    const e = good(); e.architecture.flows[0].steps[0].from = "vvv";
    expect(msgs(e)).toContain("vvv");
  });
  it("enforces minimum content", () => {
    let d = good(); d.schema.tables = [d.schema.tables[0]]; d.schema.relations = []; d.schema.enums = [];
    expect(msgs(d)).toContain("tables");
    d = good(); d.architecture.nodes.pop(); d.architecture.edges = []; d.architecture.flows[0].steps = [{ from: "c", to: "s", text: "t" }];
    expect(msgs(d)).toContain("nodes");
    d = good(); d.patterns.pop();
    expect(msgs(d)).toContain("patterns");
    d = good(); d.architecture.flows = [];
    expect(msgs(d)).toContain("flow");
    d = good(); d.architecture.flows[0].steps = [];
    expect(msgs(d)).toContain("steps");
  });
  it("allows empty tables with storageNote", () => {
    const d = good(); d.schema.tables = []; d.schema.relations = []; d.schema.enums = [];
    expect(validateDesign(d, sources)).toEqual([]);
    delete d.schema.storageNote;
    expect(msgs(d)).toContain("storageNote");
  });
  it("rejects wrong enum value shape", () => {
    const d = good(); d.schema.enums[0].values = ["NEW"];
    expect(msgs(d)).toContain("OrderStatus");
    const e = good(); e.schema.enums[0].values = [];
    expect(msgs(e)).toContain("OrderStatus");
  });
  it("rejects unknown kinds", () => {
    let d = good(); d.schema.tables[0].columns[0].key = "weird";
    expect(msgs(d)).toContain("weird");
    d = good(); d.schema.relations[0].kind = "2-2";
    expect(msgs(d)).toContain("2-2");
    d = good(); d.architecture.nodes[0].kind = "blob";
    expect(msgs(d)).toContain("blob");
    d = good(); d.patterns[0].kind = "magic";
    expect(msgs(d)).toContain("magic");
  });
});
