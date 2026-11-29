package archetype.q06;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.TreeMap;

/**
 * Bounded, newest-first list of posts (a Redis sorted set in production). Keyed by post id so duplicate pushes are
 * idempotent and out-of-order pushes (follow backfill) land in the right place. All methods are synchronized.
 */
final class Timeline {
    private final int capacity;
    private final TreeMap<Long, Post> byId = new TreeMap<>(Collections.reverseOrder());

    Timeline(int capacity) {
        this.capacity = capacity;
    }

    synchronized void push(Post post) {
        byId.put(post.id, post);
        while (byId.size() > capacity) byId.pollLastEntry();
    }

    /** Posts with id strictly below {@code beforeId}, newest first, at most {@code max}. */
    synchronized List<Post> before(long beforeId, int max) {
        List<Post> out = new ArrayList<>();
        for (Post p : byId.tailMap(beforeId, false).values()) {
            if (out.size() == max) break;
            out.add(p);
        }
        return out;
    }

    synchronized int size() {
        return byId.size();
    }
}
