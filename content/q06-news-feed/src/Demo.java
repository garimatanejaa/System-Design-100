package archetype.q06;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

public class Demo {
    private static final class TestClock extends Clock {
        private volatile long now = 1_000_000_000L;

        void advanceHours(long h) {
            now += h * 3_600_000L;
        }

        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return this; }
        @Override public Instant instant() { return Instant.ofEpochMilli(now); }
    }

    private static void check(boolean cond, String msg) {
        if (!cond) throw new AssertionError(msg);
    }

    private static List<Long> ids(List<Post> posts) {
        List<Long> out = new ArrayList<>();
        for (Post p : posts) out.add(p.id);
        return out;
    }

    public static void main(String[] args) throws Exception {
        TestClock clock = new TestClock();
        FeedService feed = new FeedService(clock, Ranker.chronological(), 3, 100);

        // Follow graph: idempotent, no self follow
        feed.follow("fan1", "alice");
        feed.follow("fan1", "alice");
        try {
            feed.follow("alice", "alice");
            throw new AssertionError("self follow must fail");
        } catch (IllegalArgumentException expected) {
            // expected
        }

        // Fan-out on write: followers get the post in their precomputed timeline, newest first
        feed.follow("fan2", "alice");
        long p1 = feed.post("alice", "first");
        long p2 = feed.post("alice", "second");
        check(feed.cachedHomeSize("fan1") == 2 && feed.cachedHomeSize("fan2") == 2, "fan-out wrote to followers");
        check(ids(feed.home("fan1", 10, null).posts()).equals(List.of(p2, p1)), "newest first");
        check(feed.cachedHomeSize("stranger") == 0, "non-followers get nothing");
        try {
            feed.post("alice", "  ");
            throw new AssertionError("blank post must fail");
        } catch (IllegalArgumentException expected) {
            // expected
        }

        // Follow backfills recent posts; unfollow hides them immediately
        feed.follow("late", "alice");
        check(ids(feed.home("late", 10, null).posts()).equals(List.of(p2, p1)), "backfill on follow");
        feed.unfollow("late", "alice");
        check(feed.home("late", 10, null).posts().isEmpty(), "unfollow hides posts");
        check(ids(feed.userTimeline("alice", 10)).equals(List.of(p2, p1)), "user timeline");

        // Celebrity: reaching the threshold stops fan-out, reads merge pulled posts in order
        feed.follow("fan3", "star");
        feed.follow("fan1", "star");
        feed.follow("fan2", "star");
        long s1 = feed.post("star", "celebrity post");
        check(feed.cachedHomeSize("fan3") == 0, "celebrity posts are not fanned out");
        long p3 = feed.post("alice", "third");
        List<Post> merged = feed.home("fan1", 10, null).posts();
        check(ids(merged).equals(List.of(p3, s1, p2, p1)), "pull merged with push, deduped and ordered");
        check(ids(feed.home("fan3", 10, null).posts()).equals(List.of(s1)), "pulled at read time");

        // Cursor pagination: no gaps or duplicates
        FeedService big = new FeedService(clock, Ranker.chronological(), 1000, 100);
        big.follow("reader", "writer");
        for (int i = 0; i < 25; i++) big.post("writer", "post " + i);
        Set<Long> seen = new HashSet<>();
        FeedService.Cursor cursor = null;
        int pages = 0;
        do {
            FeedService.Page page = big.home("reader", 10, cursor);
            for (Post p : page.posts()) check(seen.add(p.id), "duplicate across pages");
            cursor = page.next();
            pages++;
        } while (cursor != null);
        check(seen.size() == 25 && pages == 3, "all posts paged exactly once");

        // Timelines are bounded
        FeedService small = new FeedService(clock, Ranker.chronological(), 1000, 5);
        small.follow("r", "w");
        for (int i = 0; i < 20; i++) small.post("w", "p" + i);
        check(small.cachedHomeSize("r") == 5, "timeline capped");

        // Ranking hook: engagement beats recency; likes are idempotent per user
        FeedService ranked = new FeedService(clock, Ranker.engagement(6), 1000, 100);
        ranked.follow("reader", "writer");
        long old = ranked.post("writer", "popular but older");
        clock.advanceHours(1);
        long fresh = ranked.post("writer", "fresh");
        check(ids(ranked.home("reader", 10, null).posts()).equals(List.of(fresh, old)), "no likes: newer wins");
        check(ranked.like("u1", old) && !ranked.like("u1", old), "like is idempotent per user");
        for (int i = 2; i <= 6; i++) ranked.like("u" + i, old);
        check(ids(ranked.home("reader", 10, null).posts()).equals(List.of(old, fresh)), "likes outrank recency");

        // Ranked pagination: engagement order is stable across pages, no gaps or duplicates, for a non-chronological ranker
        FeedService liked = new FeedService(clock, Ranker.engagement(6), 1000, 100);
        liked.follow("reader", "writer");
        List<Long> postIds = new ArrayList<>();
        for (int i = 0; i < 23; i++) {
            postIds.add(liked.post("writer", "p" + i));
            clock.advanceHours(1);
        }
        for (int i = 0; i < 23; i += 3) for (int u = 0; u < i; u++) liked.like("fan" + u, postIds.get(i));
        List<Long> allAtOnce = ids(liked.home("reader", 100, null).posts());
        List<Long> paged = new ArrayList<>();
        FeedService.Cursor c = null;
        do {
            FeedService.Page page = liked.home("reader", 5, c);
            paged.addAll(ids(page.posts()));
            c = page.next();
        } while (c != null);
        check(paged.equals(allAtOnce) && new HashSet<>(paged).size() == 23, "pages concatenate to the single ranked order");
        check(!allAtOnce.equals(ids(liked.userTimeline("writer", 100))), "ranked order differs from chronological");

        // Concurrent posts and follows: nothing lost, nothing duplicated
        FeedService conc = new FeedService(clock, Ranker.chronological(), 1000, 10_000);
        int writers = 8, perWriter = 200;
        ExecutorService pool = Executors.newFixedThreadPool(writers);
        CountDownLatch start = new CountDownLatch(1);
        for (int w = 0; w < writers; w++) {
            final String author = "w" + w;
            pool.submit(() -> {
                start.await();
                conc.follow("sink", author);
                for (int i = 0; i < perWriter; i++) conc.post(author, "m" + i);
                return null;
            });
        }
        start.countDown();
        pool.shutdown();
        check(pool.awaitTermination(30, TimeUnit.SECONDS), "workers finished");
        List<Post> all = conc.home("sink", 10_000, null).posts();
        check(all.size() == writers * perWriter && new HashSet<>(ids(all)).size() == all.size(), "no lost or duplicate posts");
        for (int i = 1; i < all.size(); i++) check(all.get(i - 1).id > all.get(i).id, "order holds under concurrency");

        System.out.println("OK");
    }
}
