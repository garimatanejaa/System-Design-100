package archetype.q01;

import java.time.Instant;

/** Immutable mapping record. expiresAt may be null (never expires). */
public record ShortUrl(String code, String longUrl, Instant createdAt, Instant expiresAt) {
    public boolean isExpired(Instant now) {
        return expiresAt != null && !now.isBefore(expiresAt);
    }
}
