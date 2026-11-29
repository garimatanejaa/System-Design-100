package archetype.q04;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.locks.ReentrantLock;

/**
 * Seat inventory for one flight. Seats are AVAILABLE, HELD (until the hold expires) or BOOKED.
 * Thread-safe: one lock per flight serializes seat changes, so two buyers can never take the same seat, while
 * different flights never contend. Expired holds are reclaimed lazily at the start of every operation.
 */
final class FlightInventory {
    private enum State { AVAILABLE, HELD, BOOKED }

    private final Flight flight;
    private final PricingStrategy pricing;
    private final Map<String, State> seats = new HashMap<>();
    private final Map<String, Hold> holds = new HashMap<>();
    private final ReentrantLock lock = new ReentrantLock();
    private int holdCounter;

    FlightInventory(Flight flight, PricingStrategy pricing) {
        this.flight = flight;
        this.pricing = pricing;
        for (String s : flight.seatIds()) seats.put(s, State.AVAILABLE);
    }

    int availableSeats(Instant now) {
        lock.lock();
        try {
            reclaimExpired(now);
            return (int) seats.values().stream().filter(s -> s == State.AVAILABLE).count();
        } finally {
            lock.unlock();
        }
    }

    long quote(Instant now) {
        lock.lock();
        try {
            reclaimExpired(now);
            return pricing.seatPriceCents(flight, unavailable(), now);
        } finally {
            lock.unlock();
        }
    }

    Hold hold(String userId, List<String> seatIds, Instant now, Duration ttl) {
        Set<String> wanted = new LinkedHashSet<>(seatIds);
        if (wanted.isEmpty() || wanted.size() != seatIds.size()) throw new IllegalArgumentException("seat list empty or duplicated");
        lock.lock();
        try {
            reclaimExpired(now);
            for (String s : wanted) {
                if (!seats.containsKey(s)) throw new IllegalArgumentException("no such seat: " + s);
                if (seats.get(s) != State.AVAILABLE) throw new SeatUnavailableException(s);
            }
            long perSeat = pricing.seatPriceCents(flight, unavailable(), now); // price locked for the whole hold
            for (String s : wanted) seats.put(s, State.HELD);
            Hold hold = new Hold(flight.id() + "-h" + (++holdCounter), flight.id(), userId, List.copyOf(wanted),
                    perSeat * wanted.size(), now.plus(ttl));
            holds.put(hold.id(), hold);
            return hold;
        } finally {
            lock.unlock();
        }
    }

    /** Turns a live hold into booked seats. Fails if the hold expired or belongs to someone else. */
    List<String> confirm(String holdId, String userId, Instant now) {
        lock.lock();
        try {
            reclaimExpired(now);
            Hold hold = holds.get(holdId);
            if (hold == null) throw new HoldExpiredException(holdId);
            if (!hold.userId().equals(userId)) throw new IllegalArgumentException("hold belongs to another user");
            holds.remove(holdId);
            for (String s : hold.seatIds()) seats.put(s, State.BOOKED);
            return hold.seatIds();
        } finally {
            lock.unlock();
        }
    }

    void release(String holdId, Instant now) {
        lock.lock();
        try {
            Hold hold = holds.remove(holdId);
            if (hold != null) for (String s : hold.seatIds()) seats.put(s, State.AVAILABLE);
            reclaimExpired(now);
        } finally {
            lock.unlock();
        }
    }

    void cancelSeats(List<String> seatIds) {
        lock.lock();
        try {
            for (String s : seatIds) if (seats.get(s) == State.BOOKED) seats.put(s, State.AVAILABLE);
        } finally {
            lock.unlock();
        }
    }

    private int unavailable() {
        return (int) seats.values().stream().filter(s -> s != State.AVAILABLE).count();
    }

    private void reclaimExpired(Instant now) {
        for (Hold h : new ArrayList<>(holds.values())) {
            if (h.isExpired(now)) {
                holds.remove(h.id());
                for (String s : h.seatIds()) seats.put(s, State.AVAILABLE);
            }
        }
    }
}
