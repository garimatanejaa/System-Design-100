package content

import (
	"fmt"
	"strings"
	"testing"
)

func numbered(n int) string {
	var l []string
	for i := 1; i <= n; i++ {
		l = append(l, fmt.Sprintf("line%d", i))
	}
	return strings.Join(l, "\n")
}

func TestCutSnippet(t *testing.T) {
	code, lines, err := CutSnippet(numbered(10), 3, 5)
	if err != nil || code != "line3\nline4\nline5" || lines != 3 {
		t.Fatalf("got %q %d %v", code, lines, err)
	}
	for _, r := range [][2]int{{5, 11}, {0, 3}, {6, 5}} {
		if _, _, err := CutSnippet(numbered(10), r[0], r[1]); err == nil {
			t.Fatalf("expected error for %v", r)
		}
	}
	if _, _, err := CutSnippet("", 1, 1); err == nil {
		t.Fatal("expected error on empty source")
	}
	// trailing newline does not add a line
	if _, _, err := CutSnippet("a\nb\n", 1, 3); err == nil {
		t.Fatal("expected error past last line")
	}
	crlf := strings.Repeat("x", 0)
	for i := 1; i <= 25; i++ {
		crlf += fmt.Sprintf("line %d\r\n", i)
	}
	code, _, err = CutSnippet(crlf, 2, 4)
	if err != nil || code != "line 2\nline 3\nline 4" || strings.Contains(code, "\r") {
		t.Fatalf("crlf: %q %v", code, err)
	}
}

func TestIsDeclarationStart(t *testing.T) {
	yes := []string{
		"public class A {", "final class A<T> extends B<T> {", "public sealed interface A permits B {", "enum A {", "record A(int x) {",
		"@FunctionalInterface", "/**", "/*", "// note", "    @Override", "    public static <T extends Comparable<T>> List<T> f(int x) {",
		"    private final Map<String, List<Integer>> m = new HashMap<>();", "    A(int x) {", "    public A(int x) {", "    abstract void f();",
		"    int[] arr = new int[3];", "    synchronized void f() {", "    default void f() {", "class Foo<T> {", "@interface X {", "package p;", "import a.b;",
		"non-sealed class Z extends Y {",
	}
	for _, s := range yes {
		if !IsDeclarationStart(s) {
			t.Errorf("should accept %q", s)
		}
	}
	no := []string{"        this.x = y;", "        return x;", "        foo(x);", "        x = 1;", "        if (x) {", "        else {", "        throw e;", "        } else {", " * cont", "", "    )", "   ", "}"}
	for _, s := range no {
		if IsDeclarationStart(s) {
			t.Errorf("should reject %q", s)
		}
	}
}
