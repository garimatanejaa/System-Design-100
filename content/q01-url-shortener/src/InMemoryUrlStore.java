package archetype.q01;

import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

/** Thread-safe store on a ConcurrentHashMap; putIfAbsent gives the atomic uniqueness check. */
public final class InMemoryUrlStore implements UrlStore {
    private final ConcurrentHashMap<String, ShortUrl> map = new ConcurrentHashMap<>();

    @Override
    public boolean putIfAbsent(ShortUrl url) {
        return map.putIfAbsent(url.code(), url) == null;
    }

    @Override
    public Optional<ShortUrl> get(String code) {
        return Optional.ofNullable(map.get(code));
    }

    @Override
    public boolean delete(String code) {
        return map.remove(code) != null;
    }
}
