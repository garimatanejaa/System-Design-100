package archetype.q06;

import java.time.Clock;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Hybrid feed. Normal authors are fanned out on write into each follower's bounded Timeline, so reading is one cache
 * hit. Authors with at least {@code celebrityThreshold} followers skip fan-out; their posts are pulled from the
 * author's own timeline and merged at read time. Thread-safe: concurrent maps, synchronized Timelines, atomic ids.
 */
public final class FeedService {
    public record Cursor(long asOf, double score, long id) {}

    /** {@code next} is null on the last page. */
    public record Page(List<Post> posts, Cursor next) {}

    public static final long FIRST_PAGE = Long.MAX_VALUE;

    private final Clock clock;
    private final Ranker ranker;
    private final int celebrityThreshold;
    private final int timelineCapacity;
    private final FollowGraph graph = new FollowGraph();
    private final AtomicLong ids = new AtomicLong();
    private final ConcurrentHashMap<Long, Post> posts = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Timeline> authored = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Timeline> home = new ConcurrentHashMap<>();

    public FeedService(Clock clock, Ranker ranker, int celebrityThreshold, int timelineCapacity) {
        this.clock = clock;
        this.ranker = ranker;
        this.celebrityThreshold = celebrityThreshold;
        this.timelineCapacity = timelineCapacity;
    }

    public long post(String author, String text) {
        if (text == null || text.isBlank()) throw new IllegalArgumentException("empty post");
        Post p = new Post(ids.incrementAndGet(), author, text, clock.millis());
        posts.put(p.id, p);
        timeline(authored, author).push(p);
        if (!isCelebrity(author)) {
            for (String follower : graph.followersOf(author)) timeline(home, follower).push(p);
        }
        return p.id;
    }

    public void follow(String follower, String author) {
        if (!graph.follow(follower, author)) return;
        if (!isCelebrity(author)) {
            for (Post p : timeline(authored, author).before(FIRST_PAGE, timelineCapacity)) timeline(home, follower).push(p);
        }
    }

    public void unfollow(String follower, String author) {
        graph.unfollow(follower, author);
    }

    public boolean like(String user, long postId) {
        Post p = posts.get(postId);
        if (p == null) throw new IllegalArgumentException("unknown post " + postId);
        return p.like(user);
    }

    /**
     * One page of the ranked home feed. The cursor is the (score, id) of the last post shown plus the instant scores
     * were computed at, so every page ranks the same candidate set in the same total order for any Ranker, and the
     * next page is exactly the posts ranking strictly after the cursor. A null cursor starts a new feed session.
     */
    public Page home(String user, int limit, Cursor cursor) {
        long asOf = cursor == null ? clock.millis() : cursor.asOf();
        Map<Long, Post> candidates = new LinkedHashMap<>();
        for (Post p : timeline(home, user).before(FIRST_PAGE, timelineCapacity)) candidates.put(p.id, p);
        for (String author : graph.followingOf(user)) {
            if (isCelebrity(author)) {
                for (Post p : timeline(authored, author).before(FIRST_PAGE, timelineCapacity)) candidates.put(p.id, p);
            }
        }
        List<Scored> ranked = new ArrayList<>();
        for (Post p : candidates.values()) {
            if (!graph.isFollowing(user, p.author)) continue;
            Scored sp = new Scored(p, ranker.score(p, asOf));
            if (cursor == null || sp.rankedAfter(cursor)) ranked.add(sp);
        }
        ranked.sort(Comparator.<Scored>comparingDouble(sp -> sp.score).reversed()
                .thenComparing(Comparator.<Scored>comparingLong(sp -> sp.post.id).reversed()));
        List<Post> page = new ArrayList<>();
        for (Scored sp : ranked.subList(0, Math.min(limit, ranked.size()))) page.add(sp.post);
        Cursor next = null;
        if (ranked.size() > limit) {
            Scored last = ranked.get(limit - 1);
            next = new Cursor(asOf, last.score, last.post.id);
        }
        return new Page(page, next);
    }

    private record Scored(Post post, double score) {
        boolean rankedAfter(Cursor c) {
            return score < c.score() || (score == c.score() && post.id < c.id());
        }
    }

    public List<Post> userTimeline(String author, int limit) {
        return timeline(authored, author).before(FIRST_PAGE, limit);
    }

    /** Posts pushed into the user's precomputed home timeline (excludes celebrity posts pulled at read time). */
    public int cachedHomeSize(String user) {
        return timeline(home, user).size();
    }

    private boolean isCelebrity(String author) {
        return graph.followersOf(author).size() >= celebrityThreshold;
    }

    private Timeline timeline(ConcurrentHashMap<String, Timeline> map, String user) {
        return map.computeIfAbsent(user, k -> new Timeline(timelineCapacity));
    }
}
