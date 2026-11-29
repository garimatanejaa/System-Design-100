package archetype.q01;

import java.util.Optional;

/** Key-value access by short code. Production: DynamoDB/Cassandra, sharded by code. */
public interface UrlStore {
    /** Atomically stores only if the code is absent; returns false when the code is taken. */
    boolean putIfAbsent(ShortUrl url);

    Optional<ShortUrl> get(String code);

    boolean delete(String code);
}
