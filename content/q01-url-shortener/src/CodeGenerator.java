package archetype.q01;

/** Produces unique short codes. Implementations must be thread-safe. */
public interface CodeGenerator {
    String next();
}
