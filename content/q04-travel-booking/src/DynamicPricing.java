package archetype.q04;

import java.time.Duration;
import java.time.Instant;

/**
 * Demand-based fare: base fare, plus up to +50% as the flight fills, plus a last-minute surcharge,
 * plus a small discount for booking 30+ days ahead. Pure function of its inputs, so it is thread-safe and testable.
 */
public final class DynamicPricing implements PricingStrategy {
    @Override
    public long seatPriceCents(Flight flight, int unavailableSeats, Instant now) {
        double occupancy = (double) unavailableSeats / flight.capacity();
        double multiplier = 1.0 + 0.5 * occupancy;
        long daysOut = Duration.between(now, flight.departure()).toDays();
        if (daysOut >= 30) multiplier *= 0.9;
        else if (daysOut < 3) multiplier *= 1.25;
        return Math.round(flight.baseFareCents() * multiplier);
    }
}
