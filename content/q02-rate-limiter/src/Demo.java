package archetype.q02;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

public class Demo {
    static final class TestClock extends Clock {
        private volatile long millis = 1_000_000L;
        void advance(long ms) { millis += ms; }
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return this; }
        @Override public Instant instant() { return Instant.ofEpochMilli(millis); }
        @Override public long millis() { return millis; }
    }

    private static void check(boolean cond, String msg) {
        if (!cond) throw new AssertionError(msg);
    }

    public static void main(String[] args) throws Exception {
        // Token bucket: burst up to capacity, then refill at the configured rate
        TestClock clock = new TestClock();
        TokenBucket bucket = new TokenBucket(5, 1.0, clock); // 5 burst, 1 token per second
        for (int i = 0; i < 5; i++) check(bucket.tryAcquire().allowed(), "burst " + i);
        Decision denied = bucket.tryAcquire();
        check(!denied.allowed() && denied.retryAfter().equals(Duration.ofMillis(1000)), "denied with retry " + denied.retryAfter());
        clock.advance(2000);
        check(bucket.tryAcquire().allowed() && bucket.tryAcquire().allowed(), "refilled two tokens");
        check(!bucket.tryAcquire().allowed(), "only two refilled");
        clock.advance(1_000_000); // long idle never exceeds capacity
        int burst = 0;
        while (bucket.tryAcquire().allowed()) burst++;
        check(burst == 5, "capped at capacity, got " + burst);
        check(bucket.tryAcquire(1).retryAfter().toMillis() > 0, "retry hint positive");

        // Sliding window log: exact, no boundary burst
        TestClock c2 = new TestClock();
        SlidingWindowLog log = new SlidingWindowLog(3, Duration.ofSeconds(10), c2);
        check(log.tryAcquire().allowed(), "log 1");
        c2.advance(4000);
        check(log.tryAcquire().allowed() && log.tryAcquire().allowed(), "log 2,3");
        Decision d = log.tryAcquire();
        check(!d.allowed() && d.retryAfter().toMillis() == 6000, "log retry " + d.retryAfter());
        c2.advance(6000); // first entry (t=0) leaves the window at exactly t=10s
        check(log.tryAcquire().allowed(), "log frees oldest slot");
        check(!log.tryAcquire().allowed(), "log full again");

        // Sliding window counter: previous window weighted by overlap
        TestClock c3 = new TestClock();
        c3.advance(-(c3.millis() % 10_000)); // align to a window boundary
        SlidingWindowCounter swc = new SlidingWindowCounter(10, Duration.ofSeconds(10), c3);
        for (int i = 0; i < 10; i++) check(swc.tryAcquire().allowed(), "counter fill " + i);
        check(!swc.tryAcquire().allowed(), "counter full");
        c3.advance(10_000 + 5_000); // 5s into next window: half of previous still counts (10 * 0.5)
        int allowed = 0;
        while (swc.tryAcquire().allowed()) allowed++;
        check(allowed == 5, "weighted overlap allows 5, got " + allowed);
        c3.advance(25_000); // two windows later, history forgotten
        check(swc.tryAcquire().allowed(), "history cleared");

        // Invalid arguments
        try { bucket.tryAcquire(0); throw new AssertionError("zero permits accepted"); } catch (IllegalArgumentException expected) { /* ok */ }
        try { bucket.tryAcquire(6); throw new AssertionError("over-capacity permits accepted"); } catch (IllegalArgumentException expected) { /* ok */ }

        // Per-key isolation and idle eviction
        TestClock c4 = new TestClock();
        KeyedRateLimiter keyed = new KeyedRateLimiter(() -> new SlidingWindowLog(2, Duration.ofSeconds(1), c4), c4);
        check(keyed.tryAcquire("alice").allowed() && keyed.tryAcquire("alice").allowed(), "alice 2");
        check(!keyed.tryAcquire("alice").allowed(), "alice limited");
        check(keyed.tryAcquire("bob").allowed(), "bob unaffected");
        check(keyed.trackedKeys() == 2, "two keys");
        c4.advance(5000);
        check(keyed.evictIdle(Duration.ofSeconds(1)) == 2 && keyed.trackedKeys() == 0, "idle keys evicted");
        check(keyed.tryAcquire("alice").allowed(), "fresh after eviction");

        // Concurrency: with a frozen clock exactly `limit` of many racing requests may pass
        for (int variant = 0; variant < 2; variant++) {
            TestClock c5 = new TestClock();
            KeyedRateLimiter shared = new KeyedRateLimiter(
                    variant == 0 ? () -> new TokenBucket(100, 1.0, c5) : () -> new SlidingWindowLog(100, Duration.ofMinutes(1), c5), c5);
            AtomicInteger passed = new AtomicInteger();
            ExecutorService pool = Executors.newFixedThreadPool(16);
            CountDownLatch go = new CountDownLatch(1);
            for (int t = 0; t < 16; t++) {
                pool.submit(() -> {
                    go.await();
                    for (int i = 0; i < 1000; i++) if (shared.tryAcquire("hot-key").allowed()) passed.incrementAndGet();
                    return null;
                });
            }
            go.countDown();
            pool.shutdown();
            check(pool.awaitTermination(30, TimeUnit.SECONDS), "workers finished");
            check(passed.get() == 100, "exactly 100 allowed, got " + passed.get());
            check(shared.trackedKeys() == 1, "one limiter created for the hot key");
        }

        System.out.println("q02 OK");
    }
}
