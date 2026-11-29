package archetype.q09;

import java.util.Comparator;
import java.util.List;

/** Catalog entry: metadata plus the bitrate ladder. Playback is split into fixed-length segments. */
public record Video(String id, String title, int durationSec, List<Rendition> ladder) {
    public static final int SEGMENT_SEC = 4;

    public Video {
        if (id == null || id.isBlank() || title == null || title.isBlank()) throw new IllegalArgumentException("id and title required");
        if (durationSec <= 0) throw new IllegalArgumentException("duration must be positive");
        if (ladder == null || ladder.isEmpty()) throw new IllegalArgumentException("at least one rendition");
        ladder = ladder.stream().sorted(Comparator.comparingInt(Rendition::bitrateKbps)).toList();
    }

    public int segmentCount() {
        return (durationSec + SEGMENT_SEC - 1) / SEGMENT_SEC;
    }
}
