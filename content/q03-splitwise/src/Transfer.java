package archetype.q03;

/** A suggested payment: {@code from} pays {@code to} the given amount. */
public record Transfer(String from, String to, long cents) {}
