package archetype.q09;

import java.util.List;

/**
 * Adaptive bitrate decision, a pure function so it is easy to test and swap. Only renditions whose bitrate fits within
 * a safety fraction of the throughput estimate are sustainable. Hysteresis rules: with a healthy buffer the player
 * climbs one rung at a time and rides out brief dips; with a thin buffer it drops straight to the sustainable rung and
 * never climbs, because a stall costs more than a lower resolution.
 */
final class AbrSelector {
    static final double SAFETY = 0.8;
    static final double HIGH_BUFFER_SEC = 15;

    private AbrSelector() {}

    static int initial(List<Rendition> ladder, double throughputKbps) {
        return sustainable(ladder, throughputKbps);
    }

    static int choose(List<Rendition> ladder, int current, double throughputKbps, double bufferSec) {
        int target = sustainable(ladder, throughputKbps);
        boolean healthy = bufferSec >= HIGH_BUFFER_SEC;
        if (target < current) return healthy ? current : target;
        if (target > current) return healthy ? current + 1 : current;
        return current;
    }

    /** Index of the highest rendition with bitrate within SAFETY of the estimate; the lowest rung if none fits. */
    static int sustainable(List<Rendition> ladder, double throughputKbps) {
        int best = 0;
        for (int i = 0; i < ladder.size(); i++) {
            if (ladder.get(i).bitrateKbps() <= throughputKbps * SAFETY) best = i;
        }
        return best;
    }
}
