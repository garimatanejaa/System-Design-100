package archetype.q01;

import java.net.URI;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.LongAdder;

/**
 * Service: create / resolve / delete short URLs with custom aliases, expiry and click counts.
 * Thread-safe: uniqueness comes from the store's atomic putIfAbsent, counters are LongAdders.
 */
public final class UrlShortener {
    private static final int MAX_ALIAS = 20;
    private static final int MAX_GENERATE_ATTEMPTS = 5;

    private final CodeGenerator generator;
    private final UrlStore store;
    private final Clock clock;
    private final ConcurrentHashMap<String, LongAdder> clicks = new ConcurrentHashMap<>();

    public UrlShortener(CodeGenerator generator, UrlStore store, Clock clock) {
        this.generator = generator;
        this.store = store;
        this.clock = clock;
    }

    public String shorten(String longUrl, String customAlias, Duration ttl) {
        validateUrl(longUrl);
        Instant now = clock.instant();
        Instant expiry = ttl == null ? null : now.plus(ttl);
        if (customAlias != null) {
            if (!Base62.isValid(customAlias) || customAlias.length() > MAX_ALIAS) {
                throw new IllegalArgumentException("alias must be 1-" + MAX_ALIAS + " base62 characters");
            }
            if (!claim(new ShortUrl(customAlias, longUrl, now, expiry))) {
                throw new IllegalStateException("alias already taken: " + customAlias);
            }
            return customAlias;
        }
        for (int attempt = 0; attempt < MAX_GENERATE_ATTEMPTS; attempt++) {
            String code = generator.next();
            if (claim(new ShortUrl(code, longUrl, now, expiry))) return code;
        }
        throw new IllegalStateException("could not allocate a free code");
    }

    /** Returns the target for a redirect (HTTP 302), or empty when unknown or expired. */
    public Optional<String> resolve(String code) {
        Optional<ShortUrl> hit = store.get(code);
        if (hit.isEmpty()) return Optional.empty();
        ShortUrl url = hit.get();
        if (url.isExpired(clock.instant())) {
            store.delete(code); // lazy expiry; a background sweeper reclaims codes nobody visits
            return Optional.empty();
        }
        clicks.computeIfAbsent(code, c -> new LongAdder()).increment();
        return Optional.of(url.longUrl());
    }

    public boolean delete(String code) {
        clicks.remove(code);
        return store.delete(code);
    }

    public long clickCount(String code) {
        LongAdder adder = clicks.get(code);
        return adder == null ? 0 : adder.sum();
    }

    private boolean claim(ShortUrl url) {
        // An expired record still occupies its key; free it so the code can be reused.
        store.get(url.code()).filter(old -> old.isExpired(clock.instant())).ifPresent(old -> store.delete(old.code()));
        return store.putIfAbsent(url);
    }

    private static void validateUrl(String longUrl) {
        try {
            URI uri = URI.create(longUrl);
            String scheme = uri.getScheme();
            if (scheme == null || !(scheme.equals("http") || scheme.equals("https")) || uri.getHost() == null) {
                throw new IllegalArgumentException("only absolute http(s) urls are allowed: " + longUrl);
            }
        } catch (NullPointerException | IllegalArgumentException e) {
            throw new IllegalArgumentException("invalid url: " + longUrl, e);
        }
    }
}
