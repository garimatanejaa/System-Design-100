package content

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
)

var (
	columnKeys   = []string{"pk", "fk", "unique", "index"}
	relKinds     = []string{"1-1", "1-n", "n-n"}
	nodeKinds    = []string{"client", "service", "store", "cache", "queue", "external"}
	patternKinds = []string{"creational", "structural", "behavioral", "concurrency", "distributed"}
	tableColumn  = regexp.MustCompile(`^[A-Za-z_]\w*\.[A-Za-z_]\w*$`)
	identRe      = regexp.MustCompile(`^[A-Za-z_$][\w$]*$`)
)

type obj = map[string]any

func asObj(v any) (obj, bool) { o, ok := v.(map[string]any); return o, ok }
func asStr(v any) (string, bool) {
	s, ok := v.(string)
	return s, ok && strings.TrimSpace(s) != ""
}
func asArr(v any) []any { a, _ := v.([]any); return a }
func isArr(v any) bool  { _, ok := v.([]any); return ok }

// jsStr approximates JS String(v) for message text.
func jsStr(o obj, k string) string {
	v, ok := o[k]
	if !ok {
		return "undefined"
	}
	switch x := v.(type) {
	case nil:
		return "null"
	case string:
		return x
	case map[string]any:
		return "[object Object]"
	case []any:
		parts := make([]string, len(x))
		for i, e := range x {
			if e == nil {
				continue
			}
			parts[i] = fmt.Sprint(e)
		}
		return strings.Join(parts, ",")
	default:
		return fmt.Sprint(x)
	}
}

func inKinds(v any, list []string) bool {
	s, ok := v.(string)
	return ok && inList(s, list)
}

// ValidateDesign ports design.ts validateDesign. It never panics.
func ValidateDesign(design json.RawMessage, sources map[string]string) (errs []string) {
	errs = []string{}
	defer func() {
		if r := recover(); r != nil {
			errs = append(errs, fmt.Sprintf("unexpected validation failure: %v", r))
		}
	}()
	var v any
	if len(design) == 0 {
		v = nil
	} else if err := json.Unmarshal(design, &v); err != nil {
		return append(errs, "design must be valid JSON: "+err.Error())
	}
	checkDesign(v, sources, &errs)
	return errs
}

func checkDesign(v any, sources map[string]string, errs *[]string) {
	add := func(f string, a ...any) { *errs = append(*errs, fmt.Sprintf(f, a...)) }
	d, ok := asObj(v)
	if !ok {
		add("design must be an object")
		return
	}
	if _, ok := asStr(d["overview"]); !ok {
		add("overview must be a non-empty string")
	}
	types := JavaTypeNames(sources)
	enums := enumNames(sources)

	tableCols := map[string]map[string]bool{}
	schema, ok := asObj(d["schema"])
	if !ok {
		add("schema must be an object")
	} else {
		if !isArr(schema["tables"]) {
			add("schema.tables must be an array")
		}
		tables := asArr(schema["tables"])
		for i, tv := range tables {
			t, ok := asObj(tv)
			var name string
			if ok {
				name, ok = asStr(t["name"])
			}
			if !ok {
				add("schema.tables[%d] needs a name", i)
				continue
			}
			if _, dup := tableCols[name]; dup {
				add(`schema.tables: duplicate table "%s"`, name)
			}
			if _, ok := asStr(t["purpose"]); !ok {
				add(`table "%s": purpose must be a non-empty string`, name)
			}
			cols := map[string]bool{}
			if c := asArr(t["columns"]); len(c) == 0 {
				add(`table "%s": columns must be a non-empty array`, name)
			}
			for j, cv := range asArr(t["columns"]) {
				c, ok := asObj(cv)
				var cname string
				if ok {
					cname, ok = asStr(c["name"])
					_, ok2 := asStr(c["type"])
					ok = ok && ok2
				}
				if !ok {
					add(`table "%s": columns[%d] needs name and type`, name, j)
					continue
				}
				cols[cname] = true
				if _, has := c["key"]; has && !inKinds(c["key"], columnKeys) {
					add(`table "%s" column "%s": unknown key kind "%s"`, name, cname, jsStr(c, "key"))
				}
				if nv, has := c["note"]; has {
					if _, isS := nv.(string); !isS {
						add(`table "%s" column "%s": note must be a string`, name, cname)
					}
				}
			}
			tableCols[name] = cols
		}
		if len(tableCols) < 2 {
			_, noteOK := asStr(schema["storageNote"])
			if !(len(tables) == 0 && noteOK) {
				add("schema.tables needs at least 2 tables (or an empty list with a storageNote)")
			}
		}
		if sn, has := schema["storageNote"]; has {
			if _, isS := sn.(string); !isS {
				add("schema.storageNote must be a string")
			}
		}

		if !isArr(schema["relations"]) {
			add("schema.relations must be an array")
		}
		for i, rv := range asArr(schema["relations"]) {
			r, ok := asObj(rv)
			if !ok {
				add("schema.relations[%d] must be an object", i)
				continue
			}
			for _, end := range []string{"from", "to"} {
				s, ok := asStr(r[end])
				if _, declared := tableCols[s]; !ok || !declared {
					add(`relation %d: %s "%s" is not a declared table`, i, end, jsStr(r, end))
				}
			}
			if !inKinds(r["kind"], relKinds) {
				add(`relation %d: unknown kind "%s"`, i, jsStr(r, "kind"))
			}
			if _, ok := asStr(r["label"]); !ok {
				add("relation %d: label must be a non-empty string", i)
			}
		}

		if !isArr(schema["enums"]) {
			add("schema.enums must be an array")
		}
		for i, ev := range asArr(schema["enums"]) {
			e, ok := asObj(ev)
			var name string
			if ok {
				name, ok = asStr(e["name"])
			}
			if !ok {
				add("schema.enums[%d] needs a name", i)
				continue
			}
			label := fmt.Sprintf(`enum "%s"`, name)
			values := asArr(e["values"])
			if !isArr(e["values"]) || len(values) == 0 {
				add("%s: values must be a non-empty array", label)
			} else {
				all := true
				for _, vv := range values {
					o, ok := asObj(vv)
					if !ok {
						all = false
						break
					}
					_, a := asStr(o["name"])
					_, b := asStr(o["meaning"])
					if !a || !b {
						all = false
						break
					}
				}
				if !all {
					add("%s: every value needs a name and meaning", label)
				}
			}
			us, ok := asStr(e["usedBy"])
			if !ok {
				add("%s: usedBy must be a non-empty string", label)
				continue
			}
			u := strings.TrimSpace(us)
			if tableColumn.MatchString(u) {
				parts := strings.SplitN(u, ".", 2)
				t, c := parts[0], parts[1]
				if cols, declared := tableCols[t]; !declared {
					add(`%s: usedBy table "%s" is not declared`, label, t)
				} else if !cols[c] {
					add(`%s: usedBy column "%s" is not declared on table "%s"`, label, c, t)
				}
			} else {
				ps := strings.Split(u, ",")
				bad := false
				for k := range ps {
					ps[k] = strings.TrimSpace(ps[k])
					if !identRe.MatchString(ps[k]) {
						bad = true
					}
				}
				if bad {
					add(`%s: usedBy "%s" is neither table.column nor a Java class list`, label, u)
				} else {
					for _, p := range ps {
						if !types[p] {
							add(`%s: usedBy class "%s" does not exist in src/`, label, p)
						}
					}
					if !enums[name] {
						add(`%s: no "enum %s" found in src/`, label, name)
					}
				}
			}
		}
	}

	arch, ok := asObj(d["architecture"])
	nodeIDs := map[string]bool{}
	if !ok {
		add("architecture must be an object")
	} else {
		if !isArr(arch["nodes"]) {
			add("architecture.nodes must be an array")
		}
		for i, nv := range asArr(arch["nodes"]) {
			n, ok := asObj(nv)
			var id string
			if ok {
				var ok1, ok2 bool
				id, ok1 = asStr(n["id"])
				_, ok2 = asStr(n["label"])
				ok = ok1 && ok2
			}
			if !ok {
				add("architecture.nodes[%d] needs id and label", i)
				continue
			}
			if nodeIDs[id] {
				add(`architecture.nodes: duplicate id "%s"`, id)
			}
			nodeIDs[id] = true
			if !inKinds(n["kind"], nodeKinds) {
				add(`node "%s": unknown kind "%s"`, id, jsStr(n, "kind"))
			}
		}
		if len(nodeIDs) < 3 {
			add("architecture needs at least 3 nodes")
		}
		if !isArr(arch["edges"]) {
			add("architecture.edges must be an array")
		}
		for i, ev := range asArr(arch["edges"]) {
			e, ok := asObj(ev)
			if !ok {
				add("architecture.edges[%d] must be an object", i)
				continue
			}
			for _, end := range []string{"from", "to"} {
				s, ok := asStr(e[end])
				if !ok || !nodeIDs[s] {
					add(`edge %d: %s "%s" is not a declared node`, i, end, jsStr(e, end))
				}
			}
		}
		flows := asArr(arch["flows"])
		if len(flows) < 1 {
			add("architecture needs at least 1 flow")
		}
		for i, fv := range flows {
			f, ok := asObj(fv)
			var name string
			if ok {
				name, ok = asStr(f["name"])
			}
			if !ok {
				add("architecture.flows[%d] needs a name", i)
				continue
			}
			steps := asArr(f["steps"])
			if len(steps) < 1 {
				add(`flow "%s": needs at least 1 steps entry`, name)
			}
			for j, sv := range steps {
				s, ok := asObj(sv)
				if !ok {
					add(`flow "%s": steps[%d] must be an object`, name, j)
					continue
				}
				for _, end := range []string{"from", "to"} {
					x, ok := asStr(s[end])
					if !ok || !nodeIDs[x] {
						add(`flow "%s" step %d: %s "%s" is not a node id`, name, j, end, jsStr(s, end))
					}
				}
				if _, ok := asStr(s["text"]); !ok {
					add(`flow "%s" step %d: text must be a non-empty string`, name, j)
				}
			}
		}
	}

	patterns := asArr(d["patterns"])
	if !isArr(d["patterns"]) {
		add("patterns must be an array")
	}
	if len(patterns) < 2 {
		add("design needs at least 2 patterns")
	}
	for i, pv := range patterns {
		p, ok := asObj(pv)
		var name string
		if ok {
			name, ok = asStr(p["name"])
		}
		if !ok {
			add("patterns[%d] needs a name", i)
			continue
		}
		if !inKinds(p["kind"], patternKinds) {
			add(`pattern "%s": unknown kind "%s"`, name, jsStr(p, "kind"))
		}
		if _, ok := asStr(p["why"]); !ok {
			add(`pattern "%s": why must be a non-empty string`, name)
		}
		if av, has := p["alternative"]; has {
			if _, isS := av.(string); !isS {
				add(`pattern "%s": alternative must be a string`, name)
			}
		}
		where, ok := asStr(p["where"])
		if !ok {
			add(`pattern "%s": where must be a non-empty string`, name)
			continue
		}
		for _, w := range strings.Split(where, ",") {
			w = strings.TrimSpace(w)
			if !identRe.MatchString(w) || !types[w] {
				add(`pattern "%s": where class "%s" does not exist in src/`, name, w)
			}
		}
	}
}
