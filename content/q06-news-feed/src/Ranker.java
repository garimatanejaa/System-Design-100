package archetype.q06;

/** Ranking hook: higher score shows first. Ties are broken by newer id, so output is deterministic. */
public interface Ranker {
    double score(Post post, long nowMillis);

    /** Pure recency: the classic reverse-chronological feed. */
    static Ranker chronological() {
        return (post, now) -> post.createdAt;
    }

    /** Likes boosted, exponentially decayed by age: score = (1 + likes) * 0.5^(ageHours / halfLifeHours). */
    static Ranker engagement(double halfLifeHours) {
        return (post, now) -> {
            double ageHours = Math.max(0, now - post.createdAt) / 3_600_000.0;
            return (1 + post.likes()) * Math.pow(0.5, ageHours / halfLifeHours);
        };
    }
}
