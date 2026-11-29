package archetype.q02;

import java.time.Clock;
import java.time.Duration;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Supplier;

/**
 * One independent limiter per key (user id, IP, API key), created lazily from a factory so the algorithm is
 * swappable per rule. Idle keys can be evicted to bound memory.
 * Thread-safe: ConcurrentHashMap.computeIfAbsent creates exactly one limiter per key and each limiter is itself thread-safe.
 */
public final class KeyedRateLimiter {
    private static final class Entry {
        final RateLimiter limiter;
        volatile long lastUsedMillis;

        Entry(RateLimiter limiter, long now) {
            this.limiter = limiter;
            this.lastUsedMillis = now;
        }
    }

    private final ConcurrentHashMap<String, Entry> entries = new ConcurrentHashMap<>();
    private final Supplier<RateLimiter> factory;
    private final Clock clock;

    public KeyedRateLimiter(Supplier<RateLimiter> factory, Clock clock) {
        this.factory = factory;
        this.clock = clock;
    }

    public Decision tryAcquire(String key) {
        if (key == null || key.isEmpty()) throw new IllegalArgumentException("key required");
        Entry e = entries.computeIfAbsent(key, k -> new Entry(factory.get(), clock.millis()));
        e.lastUsedMillis = clock.millis();
        return e.limiter.tryAcquire();
    }

    /** Drops keys unused for at least {@code idle}; pick idle >= the rule's window so dropping loses no state. */
    public int evictIdle(Duration idle) {
        long cutoff = clock.millis() - idle.toMillis();
        int before = entries.size();
        entries.entrySet().removeIf(en -> en.getValue().lastUsedMillis <= cutoff);
        return before - entries.size();
    }

    public int trackedKeys() {
        return entries.size();
    }
}
