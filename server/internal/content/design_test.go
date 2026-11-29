package content

import (
	"encoding/json"
	"strings"
	"testing"
)

const designSrc = "package x;\npublic class Greeter { enum Mode { A, B } static class Inner {} }\ninterface Sink {}\nrecord Point(int x) {}\n"

var designSources = map[string]string{"A.java": designSrc}

func good() map[string]any {
	var d map[string]any
	if err := json.Unmarshal([]byte(`{
  "overview": "It works end to end.",
  "schema": {
    "tables": [
      {"name":"orders","purpose":"p","columns":[{"name":"id","type":"bigint","key":"pk"},{"name":"status","type":"text"}]},
      {"name":"items","purpose":"p","columns":[{"name":"order_id","type":"bigint","key":"fk","note":"n"}]}
    ],
    "relations": [{"from":"orders","to":"items","kind":"1-n","label":"has"}],
    "enums": [
      {"name":"OrderStatus","usedBy":"orders.status","values":[{"name":"NEW","meaning":"m"}]},
      {"name":"Mode","usedBy":"Greeter","values":[{"name":"A","meaning":"m"}]}
    ],
    "storageNote": "SQL"
  },
  "architecture": {
    "nodes": [
      {"id":"c","label":"Client","kind":"client"},
      {"id":"s","label":"Svc","kind":"service"},
      {"id":"d","label":"DB","kind":"store","note":"n"}
    ],
    "edges": [{"from":"c","to":"s","label":"http"},{"from":"s","to":"d"}],
    "flows": [{"name":"f","steps":[{"from":"c","to":"s","text":"t"}]}]
  },
  "patterns": [
    {"name":"P1","kind":"creational","where":"Greeter, Sink","why":"w"},
    {"name":"P2","kind":"behavioral","where":"Inner","why":"w","alternative":"a"}
  ]
}`), &d); err != nil {
		panic(err)
	}
	return d
}

// path helpers for mutation
func sch(d map[string]any) map[string]any  { return d["schema"].(map[string]any) }
func arch(d map[string]any) map[string]any { return d["architecture"].(map[string]any) }
func at(v any, i int) map[string]any       { return v.([]any)[i].(map[string]any) }

func dmsgs(d any) string {
	b, _ := json.Marshal(d)
	return strings.Join(ValidateDesign(b, designSources), "\n")
}

func TestValidateDesignGood(t *testing.T) {
	b, _ := json.Marshal(good())
	if e := ValidateDesign(b, designSources); len(e) != 0 {
		t.Fatalf("good rejected: %v", e)
	}
}

func TestValidateDesignGarbage(t *testing.T) {
	for _, g := range []string{``, `null`, `5`, `"x"`, `[]`, `{}`, `true`, `{"schema":1,"architecture":[],"patterns":"x"}`, `{not json`,
		`{"overview":1,"schema":{"tables":[null,5,"x",[]],"relations":[1],"enums":[{"name":"E","values":"x","usedBy":3}]},"architecture":{"nodes":[null],"edges":[2],"flows":[{"name":"f","steps":[null]}, 3]},"patterns":[null,{"name":"p","where":5}]}`,
		`{"schema":{"tables":"x","relations":{},"enums":7},"architecture":{"nodes":{},"edges":"x","flows":9},"patterns":{}}`,
	} {
		e := ValidateDesign(json.RawMessage(g), designSources)
		if len(e) == 0 {
			t.Errorf("%q: expected messages", g)
		}
	}
	if e := ValidateDesign(json.RawMessage(`null`), designSources); !strings.Contains(strings.Join(e, ""), "design must be an object") {
		t.Fatalf("null: %v", e)
	}
}

func TestValidateDesignRules(t *testing.T) {
	type tc struct {
		name string
		mut  func(d map[string]any)
		want string
	}
	cases := []tc{
		{"enum with no enum in sources", func(d map[string]any) {
			sch(d)["enums"].([]any)[1] = map[string]any{"name": "Missing", "usedBy": "Greeter", "values": []any{map[string]any{"name": "A", "meaning": "m"}}}
		}, "Missing"},
		{"usedBy undeclared table", func(d map[string]any) { at(sch(d)["enums"], 0)["usedBy"] = "nope.status" }, "nope"},
		{"usedBy undeclared column", func(d map[string]any) { at(sch(d)["enums"], 0)["usedBy"] = "orders.ghost" }, "ghost"},
		{"usedBy unknown class", func(d map[string]any) { at(sch(d)["enums"], 1)["usedBy"] = "Greeter, Zed" }, `usedBy class "Zed" does not exist`},
		{"usedBy garbage", func(d map[string]any) { at(sch(d)["enums"], 1)["usedBy"] = "not valid!" }, "neither table.column nor a Java class list"},
		{"where class absent", func(d map[string]any) { at(d["patterns"], 0)["where"] = "Greeter, Nowhere" }, "Nowhere"},
		{"where garbage ident", func(d map[string]any) { at(d["patterns"], 0)["where"] = "Greeter, 1x" }, `"1x" does not exist`},
		{"relation endpoint", func(d map[string]any) { at(sch(d)["relations"], 0)["to"] = "zzz" }, "zzz"},
		{"edge endpoint", func(d map[string]any) { at(arch(d)["edges"], 0)["to"] = "qqq" }, "qqq"},
		{"flow step to", func(d map[string]any) { at(at(arch(d)["flows"], 0)["steps"], 0)["to"] = "www" }, "www"},
		{"flow step from", func(d map[string]any) { at(at(arch(d)["flows"], 0)["steps"], 0)["from"] = "vvv" }, "vvv"},
		{"min tables", func(d map[string]any) {
			s := sch(d)
			s["tables"] = s["tables"].([]any)[:1]
			s["relations"] = []any{}
			s["enums"] = []any{}
		}, "tables"},
		{"min nodes", func(d map[string]any) {
			a := arch(d)
			a["nodes"] = a["nodes"].([]any)[:2]
			a["edges"] = []any{}
		}, "nodes"},
		{"min patterns", func(d map[string]any) { d["patterns"] = d["patterns"].([]any)[:1] }, "patterns"},
		{"min flows", func(d map[string]any) { arch(d)["flows"] = []any{} }, "flow"},
		{"min steps", func(d map[string]any) { at(arch(d)["flows"], 0)["steps"] = []any{} }, "steps"},
		{"storageNote required for empty tables", func(d map[string]any) {
			s := sch(d)
			s["tables"], s["relations"], s["enums"] = []any{}, []any{}, []any{}
			delete(s, "storageNote")
		}, "storageNote"},
		{"enum values strings", func(d map[string]any) { at(sch(d)["enums"], 0)["values"] = []any{"NEW"} }, "OrderStatus"},
		{"enum values empty", func(d map[string]any) { at(sch(d)["enums"], 0)["values"] = []any{} }, "OrderStatus"},
		{"unknown column key", func(d map[string]any) { at(at(sch(d)["tables"], 0)["columns"], 0)["key"] = "weird" }, "weird"},
		{"unknown relation kind", func(d map[string]any) { at(sch(d)["relations"], 0)["kind"] = "2-2" }, "2-2"},
		{"unknown node kind", func(d map[string]any) { at(arch(d)["nodes"], 0)["kind"] = "blob" }, "blob"},
		{"unknown pattern kind", func(d map[string]any) { at(d["patterns"], 0)["kind"] = "magic" }, "magic"},
		{"overview missing", func(d map[string]any) { delete(d, "overview") }, "overview"},
		{"duplicate table", func(d map[string]any) { sch(d)["tables"].([]any)[1] = sch(d)["tables"].([]any)[0] }, "duplicate table"},
		{"duplicate node", func(d map[string]any) { arch(d)["nodes"].([]any)[1] = arch(d)["nodes"].([]any)[0] }, "duplicate id"},
		{"empty columns", func(d map[string]any) { at(sch(d)["tables"], 0)["columns"] = []any{} }, "columns must be a non-empty array"},
		{"note not string", func(d map[string]any) { at(at(sch(d)["tables"], 0)["columns"], 0)["note"] = 5 }, "note must be a string"},
		{"alternative not string", func(d map[string]any) { at(d["patterns"], 0)["alternative"] = 5 }, "alternative must be a string"},
		{"missing key null", func(d map[string]any) { at(at(sch(d)["tables"], 0)["columns"], 0)["key"] = nil }, `unknown key kind "null"`},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			d := good()
			c.mut(d)
			if got := dmsgs(d); !strings.Contains(got, c.want) {
				t.Fatalf("want %q in %q", c.want, got)
			}
		})
	}
}

func TestValidateDesignEmptyTablesWithNote(t *testing.T) {
	d := good()
	s := sch(d)
	s["tables"], s["relations"], s["enums"] = []any{}, []any{}, []any{}
	if got := dmsgs(d); got != "" {
		t.Fatalf("expected valid, got %q", got)
	}
}
