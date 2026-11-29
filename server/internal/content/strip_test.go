package content

import "testing"

func TestStripForTyping(t *testing.T) {
	cases := []struct{ name, in, want string }{
		{"drops full-line // comments and the blank line", "int a;\n// note\nint b;", "int a;\nint b;"},
		{"trailing // comment and trailing whitespace", "int a = 1; // one\nint b;", "int a = 1;\nint b;"},
		{"block comment mid-line", "int /* x */ a = 1;", "int  a = 1;"},
		{"multi-line javadoc", "class A {\n    /**\n     * Doc.\n     * @param x y\n     */\n    void f() {}\n}", "class A {\n    void f() {}\n}"},
		{"snippet starting with javadoc", "/**\n * Hi\n */\npublic class A {}\n", "public class A {}"},
		{"block comment closing on a later line", "int a; /* start\n still comment */ int b;", "int a;\n int b;"},
		{"no glue int/**/x", "int/**/x;", "int x;"},
		{"no glue spaces", "a /**/ b", "a  b"},
		{"no glue paren", "f(/**/x)", "f(x)"},
		{"http in string kept", `String u = "http://x"; // c`, `String u = "http://x";`},
		{"block marker in string", `String u = "/* not */";`, `String u = "/* not */";`},
		{"escaped quote then //", `String u = "a\"//b";`, `String u = "a\"//b";`},
		{"char literals", `char c = '/'; char d = '\''; // x`, `char c = '/'; char d = '\'';`},
		{"text block", "String t = \"\"\"\n    // keep\n    /* keep */\n    \"\"\"; // gone", "String t = \"\"\"\n    // keep\n    /* keep */\n    \"\"\";"},
		{"division and multiplication", "int a = b / c * d;\nint e = f /g;", "int a = b / c * d;\nint e = f /g;"},
		{"a / b * c", "a / b * c", "a / b * c"},
		{"blank lines removed, trailing ws trimmed", "a;   \n\n\n   \nb;\t\n", "a;\nb;"},
		{"CRLF", "a; // x\r\n\r\n/* y */\r\nb;\r\n", "a;\nb;"},
		{"lone CR", "a;\rb;", "a;\nb;"},
		{"unterminated block comment", "a;\n/* never closed\nb;", "a;"},
		{"unterminated string ends at line end", "a = \"oops; // c\nb;", "a = \"oops; // c\nb;"},
		{"unterminated text block", "a = \"\"\"\nx // y", "a = \"\"\"\nx // y"},
		{"trailing backslash at EOF in string", "a = \"x\\", "a = \"x\\"},
		{"lone quote at EOF", "'", "'"},
		{"empty", "", ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := StripForTyping(c.in); got != c.want {
				t.Fatalf("got %q want %q", got, c.want)
			}
		})
	}
}
