package archetype.q06;

import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/** Immutable tweet body plus a concurrent liker set. Ids are time-sortable and strictly increasing per service. */
public final class Post {
    final long id;
    final String author;
    final String text;
    final long createdAt;
    private final Set<String> likers = ConcurrentHashMap.newKeySet();

    Post(long id, String author, String text, long createdAt) {
        this.id = id;
        this.author = author;
        this.text = text;
        this.createdAt = createdAt;
    }

    boolean like(String user) {
        return likers.add(user);
    }

    int likes() {
        return likers.size();
    }
}
