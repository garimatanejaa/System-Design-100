package archetype.q04;

import java.util.List;

/** A paid, confirmed reservation. */
public record Booking(String id, String flightId, String userId, List<String> seatIds, long paidCents) {}
