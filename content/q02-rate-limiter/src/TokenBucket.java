package archetype.q02;

import java.time.Clock;
import java.time.Duration;

/**
 * Token bucket: holds up to {@code capacity} tokens, refilled continuously at refillPerSecond.
 * Allows bursts up to capacity while enforcing the long-run rate. O(1) memory per key.
 * Thread-safe: all state transitions happen under the instance lock (check and update are one step).
 */
public final class TokenBucket implements RateLimiter {
    private final long capacity;
    private final double refillPerMilli;
    private final Clock clock;
    private double tokens;
    private long lastRefillMillis;

    public TokenBucket(long capacity, double refillPerSecond, Clock clock) {
        if (capacity <= 0 || refillPerSecond <= 0) throw new IllegalArgumentException("capacity and rate must be positive");
        this.capacity = capacity;
        this.refillPerMilli = refillPerSecond / 1000.0;
        this.clock = clock;
        this.tokens = capacity;
        this.lastRefillMillis = clock.millis();
    }

    @Override
    public synchronized Decision tryAcquire(int permits) {
        if (permits <= 0 || permits > capacity) throw new IllegalArgumentException("permits must be in 1.." + capacity);
        refill();
        if (tokens >= permits) {
            tokens -= permits;
            return Decision.allow((long) tokens);
        }
        long waitMillis = (long) Math.ceil((permits - tokens) / refillPerMilli);
        return Decision.deny(Duration.ofMillis(waitMillis));
    }

    private void refill() {
        long now = clock.millis();
        long elapsed = Math.max(0, now - lastRefillMillis); // tolerate a clock that steps backwards
        tokens = Math.min(capacity, tokens + elapsed * refillPerMilli);
        lastRefillMillis = now;
    }
}
