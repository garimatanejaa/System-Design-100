package archetype.q06;

import java.util.Collections;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/** Directed follow edges kept in both directions so fan-out (followers) and read-merge (following) are O(degree). */
final class FollowGraph {
    private final ConcurrentHashMap<String, Set<String>> followers = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Set<String>> following = new ConcurrentHashMap<>();

    boolean follow(String follower, String author) {
        if (follower.equals(author)) throw new IllegalArgumentException("cannot follow yourself");
        boolean added = following.computeIfAbsent(follower, k -> ConcurrentHashMap.newKeySet()).add(author);
        followers.computeIfAbsent(author, k -> ConcurrentHashMap.newKeySet()).add(follower);
        return added;
    }

    boolean unfollow(String follower, String author) {
        boolean removed = following.getOrDefault(follower, Collections.emptySet()).remove(author);
        followers.getOrDefault(author, Collections.emptySet()).remove(follower);
        return removed;
    }

    boolean isFollowing(String follower, String author) {
        return following.getOrDefault(follower, Collections.emptySet()).contains(author);
    }

    Set<String> followersOf(String author) {
        return followers.getOrDefault(author, Collections.emptySet());
    }

    Set<String> followingOf(String user) {
        return following.getOrDefault(user, Collections.emptySet());
    }
}
