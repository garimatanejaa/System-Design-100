package archetype.q00;

import java.util.List;

public class Demo {
    public static void main(String[] args) {
        Greeter g = new Greeter("Hello");
        String out = g.greet("World");
        System.out.println(out);
        assert out.equals("Hello, World!") : "unexpected greeting: " + out;
        assert new Greeter("Hi").greet("Ann").equals("Hi, Ann!");

        Greeter h = new Greeter("Hey");
        String all = h.greetAll(List.of("A", "B", "C"));
        assert all.equals("Hey, A! Hey, B! Hey, C!") : "unexpected: " + all;
        assert h.count() == 3 : "count " + h.count();
        assert h.history().size() == 3;
        assert h.last().equals("Hey, C!");
        assert new Greeter("x").last().isEmpty();

        try {
            new Greeter(null);
            assert false : "expected NPE";
        } catch (NullPointerException expected) {
            System.out.println("null greeting rejected");
        }
        try {
            h.history().add("nope");
            assert false : "history must be immutable";
        } catch (UnsupportedOperationException expected) {
            System.out.println("history is read-only");
        }
        System.out.println("OK");
    }
}
