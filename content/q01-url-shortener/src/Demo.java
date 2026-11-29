package archetype.q01;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

public class Demo {
    /** Mutable clock so expiry can be tested without sleeping. */
    static final class TestClock extends Clock {
        private volatile Instant now = Instant.parse("2026-01-01T00:00:00Z");
        void advance(Duration d) { now = now.plus(d); }
        @Override public ZoneOffset getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(java.time.ZoneId zone) { return this; }
        @Override public Instant instant() { return now; }
    }

    private static void check(boolean cond, String msg) {
        if (!cond) throw new AssertionError(msg);
    }

    public static void main(String[] args) throws Exception {
        // Base62 round trip
        check(Base62.encode(0).equals("0"), "zero");
        check(Base62.encode(61).equals("Z"), "61 -> Z");
        check(Base62.encode(62).equals("10"), "62 -> 10");
        for (long v : new long[] {1, 999, 123_456_789_012L}) check(Base62.decode(Base62.encode(v)) == v, "round trip " + v);

        TestClock clock = new TestClock();
        UrlShortener svc = new UrlShortener(
                new CounterCodeGenerator(new CounterCodeGenerator.BlockLease(100), 100), new InMemoryUrlStore(), clock);

        // Create and redirect
        String code = svc.shorten("https://example.com/very/long/path", null, null);
        check(code.length() <= 7 && Base62.isValid(code), "code shape " + code);
        check(svc.resolve(code).equals(Optional.of("https://example.com/very/long/path")), "redirect target");
        check(svc.resolve("nope").isEmpty(), "unknown code");

        // Codes are distinct and not sequential
        String c2 = svc.shorten("https://example.com/b", null, null);
        check(!code.equals(c2), "distinct codes");

        // Custom alias, collision rejected
        check(svc.shorten("https://example.com/promo", "promo", null).equals("promo"), "alias");
        try {
            svc.shorten("https://example.com/other", "promo", null);
            throw new AssertionError("duplicate alias accepted");
        } catch (IllegalStateException expected) { /* alias taken */ }
        try {
            svc.shorten("https://example.com/x", "bad alias!", null);
            throw new AssertionError("invalid alias accepted");
        } catch (IllegalArgumentException expected) { /* rejected */ }

        // URL validation
        for (String bad : new String[] {"ftp://x.com/a", "not a url", "/relative", ""}) {
            try {
                svc.shorten(bad, null, null);
                throw new AssertionError("accepted bad url: " + bad);
            } catch (IllegalArgumentException expected) { /* rejected */ }
        }

        // Expiry (lazy) and alias reuse after expiry
        svc.shorten("https://example.com/temp", "flash", Duration.ofMinutes(10));
        check(svc.resolve("flash").isPresent(), "alive before expiry");
        clock.advance(Duration.ofMinutes(10));
        check(svc.resolve("flash").isEmpty(), "expired at ttl");
        check(svc.shorten("https://example.com/new", "flash", null).equals("flash"), "alias reusable after expiry");

        // Click analytics and delete
        svc.resolve(code);
        svc.resolve(code);
        check(svc.clickCount(code) == 3, "clicks " + svc.clickCount(code));
        check(svc.delete(code) && svc.resolve(code).isEmpty(), "deleted");

        // Concurrency: unique codes across generators sharing one lease and one store
        CounterCodeGenerator.BlockLease lease = new CounterCodeGenerator.BlockLease(50);
        UrlStore shared = new InMemoryUrlStore();
        int threads = 8, perThread = 500;
        Set<String> seen = ConcurrentHashMap.newKeySet();
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch start = new CountDownLatch(1);
        for (int t = 0; t < threads; t++) {
            UrlShortener node = new UrlShortener(new CounterCodeGenerator(lease, 50), shared, clock);
            pool.submit(() -> {
                start.await();
                for (int i = 0; i < perThread; i++) seen.add(node.shorten("https://example.com/" + i, null, null));
                return null;
            });
        }
        start.countDown();
        pool.shutdown();
        check(pool.awaitTermination(30, TimeUnit.SECONDS), "workers finished");
        check(seen.size() == threads * perThread, "unique codes " + seen.size());

        System.out.println("q01 OK");
    }
}
