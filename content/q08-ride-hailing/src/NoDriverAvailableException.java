package archetype.q08;

/** Raised when no available driver could be reserved within the search radius. */
public final class NoDriverAvailableException extends RuntimeException {
    public NoDriverAvailableException(String message) {
        super(message);
    }
}
