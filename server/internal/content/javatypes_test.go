package content

import (
	"sort"
	"strings"
	"testing"
)

func names(m map[string]bool) string {
	var s []string
	for k := range m {
		s = append(s, k)
	}
	sort.Strings(s)
	return strings.Join(s, ",")
}

func TestJavaTypeNames(t *testing.T) {
	cases := []struct{ name, src, want string }{
		{"nested enum record interface, ignores comments and strings",
			"// class Fake {}\n/* enum Ghost {} */\nclass Real { String s = \"class Str {}\"; enum Deep { X } interface I {} record R(int a) {} }",
			"Deep,I,R,Real"},
		{"generic class", "class Foo<T> {}", "Foo"},
		{"sealed interface permits", "public sealed interface X permits A, B {}\nfinal class A implements X {}\nfinal class B implements X {}", "A,B,X"},
		{"text block containing enum Fake", "class C { String t = \"\"\"\n enum Fake { }\n \"\"\"; }", "C"},
		{"record as identifier", "class C { int record = 1; void f() { record = 2; } }", "C"},
		{"@interface", "@interface Marker {}", "Marker"},
		{"nested types", "class O { static class I1 { class I2 {} } }", "I1,I2,O"},
		{"class literal not a declaration", "class C { Class<?> k = Foo.class; Object o = x.class; }", "C"},
		{"unterminated comment", "class A {} /* open", "A"},
		{"empty", "", ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := names(JavaTypeNames(map[string]string{"A.java": c.src})); got != c.want {
				t.Fatalf("got %q want %q", got, c.want)
			}
		})
	}
}
