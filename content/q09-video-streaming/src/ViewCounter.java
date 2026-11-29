package archetype.q09;

import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.LongAdder;

/** Per-video view totals. LongAdder stripes the cell so a viral video does not serialise on one hot counter. */
final class ViewCounter {
    private final ConcurrentHashMap<String, LongAdder> counts = new ConcurrentHashMap<>();

    void increment(String videoId) {
        counts.computeIfAbsent(videoId, k -> new LongAdder()).increment();
    }

    long count(String videoId) {
        LongAdder a = counts.get(videoId);
        return a == null ? 0 : a.sum();
    }
}
