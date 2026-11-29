package archetype.q02;

import java.time.Clock;
import java.time.Duration;
import java.util.ArrayDeque;

/**
 * Sliding window log: remembers the timestamp of every accepted request in the last window.
 * Exact (no boundary burst) but O(limit) memory per key.
 * Thread-safe via the instance lock.
 */
public final class SlidingWindowLog implements RateLimiter {
    private final int limit;
    private final long windowMillis;
    private final Clock clock;
    private final ArrayDeque<Long> accepted = new ArrayDeque<>();

    public SlidingWindowLog(int limit, Duration window, Clock clock) {
        if (limit <= 0 || window.isZero() || window.isNegative()) throw new IllegalArgumentException("invalid limit or window");
        this.limit = limit;
        this.windowMillis = window.toMillis();
        this.clock = clock;
    }

    @Override
    public synchronized Decision tryAcquire(int permits) {
        if (permits <= 0 || permits > limit) throw new IllegalArgumentException("permits must be in 1.." + limit);
        long now = clock.millis();
        while (!accepted.isEmpty() && accepted.peekFirst() <= now - windowMillis) accepted.pollFirst();
        if (accepted.size() + permits > limit) {
            // The request fits once enough of the oldest entries have aged out.
            long[] ts = accepted.stream().mapToLong(Long::longValue).toArray();
            int needToExpire = accepted.size() + permits - limit;
            long frees = ts[needToExpire - 1] + windowMillis;
            return Decision.deny(Duration.ofMillis(Math.max(1, frees - now)));
        }
        for (int i = 0; i < permits; i++) accepted.addLast(now);
        return Decision.allow(limit - accepted.size());
    }
}
