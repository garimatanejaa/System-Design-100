package archetype.q04;

/** Thrown when confirming a hold that has expired or never existed. */
public class HoldExpiredException extends RuntimeException {
    public HoldExpiredException(String holdId) {
        super("hold expired or unknown: " + holdId);
    }
}
