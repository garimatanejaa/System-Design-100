package archetype.q09;

import java.util.Optional;

/**
 * One client's playback cursor over a chunked video. Each call to {@link #next} feeds the last download speed to the
 * estimator, lets the ABR pick a rendition and returns the next segment to fetch. Methods are synchronized because a
 * session is touched by the player loop and by heartbeat handlers.
 */
public final class PlaybackSession {
    public record SegmentRequest(String videoId, int index, Rendition rendition) {}

    public final String id;
    public final String user;
    public final Video video;
    private final ThroughputEstimator estimator = new ThroughputEstimator(0.4, 1500);
    private int nextIndex;
    private int rungIndex = -1;
    private long lastTimestamp = Long.MIN_VALUE;
    private double watchedSec;
    private boolean viewCounted;

    PlaybackSession(String id, String user, Video video, int startSegment) {
        this.id = id;
        this.user = user;
        this.video = video;
        this.nextIndex = startSegment;
    }

    /** @param lastSegmentKbps measured speed of the previous segment, or a non-positive value before the first one */
    public synchronized Optional<SegmentRequest> next(double lastSegmentKbps, double bufferSec) {
        if (nextIndex >= video.segmentCount()) return Optional.empty();
        if (lastSegmentKbps > 0) estimator.sample(lastSegmentKbps);
        rungIndex = rungIndex < 0
                ? AbrSelector.initial(video.ladder(), estimator.estimateKbps())
                : AbrSelector.choose(video.ladder(), rungIndex, estimator.estimateKbps(), bufferSec);
        return Optional.of(new SegmentRequest(video.id(), nextIndex++, video.ladder().get(rungIndex)));
    }

    public synchronized void seek(int positionSec) {
        int target = Math.max(0, positionSec) / Video.SEGMENT_SEC;
        nextIndex = Math.min(target, video.segmentCount());
    }

    /** Records a heartbeat; returns true exactly once, when the watch-time threshold is first crossed. */
    synchronized boolean addWatched(long timestamp, double deltaSec, double thresholdSec) {
        if (timestamp <= lastTimestamp) return false;
        lastTimestamp = timestamp;
        watchedSec += deltaSec;
        if (viewCounted || watchedSec < thresholdSec) return false;
        viewCounted = true;
        return true;
    }
}
