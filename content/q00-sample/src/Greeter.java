package archetype.q00;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

/**
 * A small greeter that formats greetings and remembers how many it produced.
 */
public class Greeter {
    private final String greeting;
    private final List<String> history = new ArrayList<>();
    private int count;

    public Greeter(String greeting) {
        this.greeting = Objects.requireNonNull(greeting, "greeting");
    }

    public String greet(String name) {
        Objects.requireNonNull(name, "name");
        String out = greeting + ", " + name + "!";
        history.add(out);
        count++;
        return out;
    }

    public String greetAll(List<String> names) {
        StringBuilder sb = new StringBuilder();
        for (String name : names) {
            if (sb.length() > 0) {
                sb.append(' ');
            }
            sb.append(greet(name));
        }
        return sb.toString();
    }

    public int count() {
        return count;
    }

    public List<String> history() {
        return List.copyOf(history);
    }

    public String last() {
        if (history.isEmpty()) {
            return "";
        }
        return history.get(history.size() - 1);
    }
}
