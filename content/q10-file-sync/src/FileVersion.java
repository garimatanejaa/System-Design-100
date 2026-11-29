package archetype.q10;

import java.util.List;

/** Immutable file version: an ordered list of chunk hashes (empty plus {@code deleted} for a tombstone). */
public record FileVersion(int number, List<String> chunks, long size, boolean deleted, String device) {
    public FileVersion {
        chunks = List.copyOf(chunks);
    }
}
