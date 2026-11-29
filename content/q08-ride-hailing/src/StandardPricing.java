package archetype.q08;

/** Base plus distance plus time, scaled by surge, with a minimum fare. Surge grows linearly with demand over supply, capped. */
public final class StandardPricing implements PricingPolicy {
    private final long baseCents = 250;
    private final long perKmCents = 120;
    private final long perMinuteCents = 30;
    private final long minimumCents = 500;
    private final double surgeCap = 3.0;

    @Override
    public double surge(int openRequests, int availableDrivers) {
        if (availableDrivers <= 0) return surgeCap;
        double ratio = (double) openRequests / availableDrivers;
        return ratio <= 1.0 ? 1.0 : Math.min(surgeCap, 1.0 + 0.5 * (ratio - 1.0));
    }

    @Override
    public long fare(double km, double minutes, double surge) {
        long raw = baseCents + Math.round(perKmCents * km) + Math.round(perMinuteCents * minutes);
        return Math.max(minimumCents, Math.round(raw * surge));
    }

    @Override
    public long cancellationFee() {
        return 200;
    }
}
