package archetype.q00;

public class Demo {
    public static void main(String[] args) {
        Greeter g = new Greeter("Hello");
        String out = g.greet("World");
        System.out.println(out);
        assert out.equals("Hello, World!") : "unexpected greeting: " + out;
        assert new Greeter("Hi").greet("Ann").equals("Hi, Ann!");
    }
}
