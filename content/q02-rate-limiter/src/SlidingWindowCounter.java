package archetype.q02;

import java.time.Clock;
import java.time.Duration;

/**
 * Sliding window counter: two fixed-window counters, with the previous window weighted by how much of it still
 * overlaps the sliding window. O(1) memory, a close approximation of the exact log.
 * Thread-safe via the instance lock.
 */
public final class SlidingWindowCounter implements RateLimiter {
    private final int limit;
    private final long windowMillis;
    private final Clock clock;
    private long currentWindowStart;
    private long currentCount;
    private long previousCount;

    public SlidingWindowCounter(int limit, Duration window, Clock clock) {
        if (limit <= 0 || window.isZero() || window.isNegative()) throw new IllegalArgumentException("invalid limit or window");
        this.limit = limit;
        this.windowMillis = window.toMillis();
        this.clock = clock;
        this.currentWindowStart = clock.millis() / windowMillis * windowMillis;
    }

    @Override
    public synchronized Decision tryAcquire(int permits) {
        if (permits <= 0 || permits > limit) throw new IllegalArgumentException("permits must be in 1.." + limit);
        long now = clock.millis();
        long windowStart = now / windowMillis * windowMillis;
        if (windowStart != currentWindowStart) {
            previousCount = (windowStart - currentWindowStart == windowMillis) ? currentCount : 0;
            currentCount = 0;
            currentWindowStart = windowStart;
        }
        double overlap = 1.0 - (double) (now - windowStart) / windowMillis;
        double estimated = previousCount * overlap + currentCount;
        if (estimated + permits > limit) {
            return Decision.deny(Duration.ofMillis(windowStart + windowMillis - now));
        }
        currentCount += permits;
        return Decision.allow((long) Math.floor(limit - (estimated + permits)));
    }
}
