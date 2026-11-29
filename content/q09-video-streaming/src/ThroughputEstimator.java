package archetype.q09;

/** Exponentially weighted moving average of per-segment download speed, so one slow segment does not whipsaw quality. */
final class ThroughputEstimator {
    private final double alpha;
    private double estimateKbps;
    private boolean seeded;

    ThroughputEstimator(double alpha, double initialKbps) {
        this.alpha = alpha;
        this.estimateKbps = initialKbps;
    }

    void sample(double kbps) {
        if (kbps <= 0) throw new IllegalArgumentException("sample must be positive");
        estimateKbps = seeded ? alpha * kbps + (1 - alpha) * estimateKbps : kbps;
        seeded = true;
    }

    double estimateKbps() {
        return estimateKbps;
    }
}
