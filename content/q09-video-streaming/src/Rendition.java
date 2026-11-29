package archetype.q09;

/** One encoded ladder rung, e.g. 720p at 2500 kbps. Videos keep their ladder sorted by ascending bitrate. */
public record Rendition(String name, int bitrateKbps, int height) {
    public Rendition {
        if (bitrateKbps <= 0 || height <= 0) throw new IllegalArgumentException("bitrate and height must be positive");
    }
}
