package archetype.q04;

import java.time.Instant;
import java.util.List;

/** A scheduled flight with a fixed seat map. */
public record Flight(String id, String origin, String destination, Instant departure, long baseFareCents, List<String> seatIds) {
    public Flight {
        if (seatIds.isEmpty()) throw new IllegalArgumentException("flight needs seats");
        seatIds = List.copyOf(seatIds);
    }

    public int capacity() {
        return seatIds.size();
    }
}
