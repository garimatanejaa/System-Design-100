package archetype.q02;

/** One limiter instance guards one subject (a user, an IP, an API key). Implementations are thread-safe. */
public interface RateLimiter {
    /** Tries to consume {@code permits}; never blocks. */
    Decision tryAcquire(int permits);

    default Decision tryAcquire() {
        return tryAcquire(1);
    }
}
