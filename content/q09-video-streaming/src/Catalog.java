package archetype.q09;

import java.util.List;
import java.util.Locale;
import java.util.concurrent.ConcurrentHashMap;

/** Video metadata store with substring search. Thread-safe via a concurrent map; ids are unique. */
public final class Catalog {
    private final ConcurrentHashMap<String, Video> videos = new ConcurrentHashMap<>();

    public void add(Video v) {
        if (videos.putIfAbsent(v.id(), v) != null) throw new IllegalArgumentException("duplicate video " + v.id());
    }

    public Video get(String id) {
        Video v = videos.get(id);
        if (v == null) throw new IllegalArgumentException("unknown video " + id);
        return v;
    }

    public List<Video> search(String term) {
        String needle = term.toLowerCase(Locale.ROOT);
        return videos.values().stream()
                .filter(v -> v.title().toLowerCase(Locale.ROOT).contains(needle))
                .sorted((a, b) -> a.id().compareTo(b.id()))
                .toList();
    }
}
