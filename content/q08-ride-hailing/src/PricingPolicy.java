package archetype.q08;

/** Pricing strategy; swap per city or vehicle class. Amounts are minor currency units (cents) to avoid float drift. */
public interface PricingPolicy {
    /** Multiplier from marketplace pressure: open requests in the zone versus drivers available nearby. */
    double surge(int openRequests, int availableDrivers);

    long fare(double km, double minutes, double surge);

    long cancellationFee();
}
