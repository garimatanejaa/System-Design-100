package archetype.q04;

import java.time.Instant;
import java.util.List;

/** Temporary reservation of seats with a price locked at hold time. Becomes a Booking on payment. */
public record Hold(String id, String flightId, String userId, List<String> seatIds, long totalCents, Instant expiresAt) {
    public boolean isExpired(Instant now) {
        return !now.isBefore(expiresAt);
    }
}
