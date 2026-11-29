package archetype.q09;

import java.util.concurrent.ConcurrentHashMap;

/**
 * Last known playback position per (user, video), shared across devices. Heartbeats can arrive late or out of order,
 * so an update is applied only if its client timestamp is newer than the stored one (last-writer-wins by timestamp,
 * resolved atomically inside compute). Finishing a video resets the position so a rewatch starts from zero.
 */
final class ResumeStore {
    private record Entry(long timestamp, int positionSec) {}

    private static final double FINISHED_FRACTION = 0.95;
    private final ConcurrentHashMap<String, Entry> positions = new ConcurrentHashMap<>();

    boolean update(String user, Video video, long timestamp, int positionSec) {
        int pos = Math.max(0, Math.min(positionSec, video.durationSec()));
        int stored = pos >= video.durationSec() * FINISHED_FRACTION ? 0 : pos;
        boolean[] applied = new boolean[1];
        positions.compute(user + "/" + video.id(), (k, old) -> {
            if (old != null && old.timestamp >= timestamp) return old;
            applied[0] = true;
            return new Entry(timestamp, stored);
        });
        return applied[0];
    }

    int resumeAt(String user, String videoId) {
        Entry e = positions.get(user + "/" + videoId);
        return e == null ? 0 : e.positionSec;
    }
}
