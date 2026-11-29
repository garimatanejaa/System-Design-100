package archetype.q04;

import java.time.Instant;

/** Prices one seat given how full the flight is and how close departure is. */
public interface PricingStrategy {
    long seatPriceCents(Flight flight, int unavailableSeats, Instant now);
}
