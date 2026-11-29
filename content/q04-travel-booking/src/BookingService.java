package archetype.q04;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Search, hold, pay and cancel. A hold protects seats for a short time while the customer pays, which is what keeps
 * two shoppers from both paying for the same seat. The seat-level work is delegated to FlightInventory.
 * Thread-safe: registries are concurrent maps and all seat state is guarded by per-flight locks.
 * The payment call is made outside the flight lock so a slow gateway never blocks other buyers.
 */
public final class BookingService {
    public static final Duration HOLD_TTL = Duration.ofMinutes(10);

    private final Map<String, Flight> flights = new ConcurrentHashMap<>();
    private final Map<String, FlightInventory> inventories = new ConcurrentHashMap<>();
    private final Map<String, Booking> bookings = new ConcurrentHashMap<>();
    private final AtomicInteger bookingCounter = new AtomicInteger();
    private final PricingStrategy pricing;
    private final PaymentGateway payments;
    private final Clock clock;

    public BookingService(PricingStrategy pricing, PaymentGateway payments, Clock clock) {
        this.pricing = pricing;
        this.payments = payments;
        this.clock = clock;
    }

    public void addFlight(Flight flight) {
        if (flights.putIfAbsent(flight.id(), flight) != null) throw new IllegalArgumentException("duplicate flight " + flight.id());
        inventories.put(flight.id(), new FlightInventory(flight, pricing));
    }

    /** Flights on the given day with enough free seats for the party, cheapest first. */
    public List<FlightOffer> search(String origin, String destination, LocalDate day, int passengers) {
        Instant now = clock.instant();
        return flights.values().stream()
                .filter(f -> f.origin().equals(origin) && f.destination().equals(destination))
                .filter(f -> f.departure().atZone(ZoneOffset.UTC).toLocalDate().equals(day))
                .filter(f -> f.departure().isAfter(now))
                .filter(f -> inventories.get(f.id()).availableSeats(now) >= passengers)
                .map(f -> new FlightOffer(f, inventories.get(f.id()).quote(now)))
                .sorted(Comparator.comparingLong(FlightOffer::seatPriceCents))
                .toList();
    }

    public Hold hold(String userId, String flightId, List<String> seatIds) {
        return inventory(flightId).hold(userId, seatIds, clock.instant(), HOLD_TTL);
    }

    /** Charges the locked price, then converts the hold into a booking. A declined card leaves the hold in place;
     * if the hold expired while paying, the charge is refunded. */
    public Booking confirm(String userId, Hold hold) {
        FlightInventory inv = inventory(hold.flightId());
        if (hold.isExpired(clock.instant())) throw new HoldExpiredException(hold.id());
        if (!payments.charge(userId, hold.totalCents())) throw new IllegalStateException("payment declined");
        List<String> seats;
        try {
            seats = inv.confirm(hold.id(), userId, clock.instant());
        } catch (HoldExpiredException e) {
            payments.refund(userId, hold.totalCents()); // charged but the seats were reclaimed: money goes back
            throw new IllegalStateException("hold expired during payment, charge refunded for " + hold.id(), e);
        }
        Booking booking = new Booking("b" + bookingCounter.incrementAndGet(), hold.flightId(), userId, seats, hold.totalCents());
        bookings.put(booking.id(), booking);
        return booking;
    }

    public void release(Hold hold) {
        inventory(hold.flightId()).release(hold.id(), clock.instant());
    }

    public boolean cancel(String bookingId) {
        Booking booking = bookings.remove(bookingId);
        if (booking == null) return false;
        inventory(booking.flightId()).cancelSeats(booking.seatIds());
        payments.refund(booking.userId(), booking.paidCents());
        return true;
    }

    public int availableSeats(String flightId) {
        return inventory(flightId).availableSeats(clock.instant());
    }

    private FlightInventory inventory(String flightId) {
        FlightInventory inv = inventories.get(flightId);
        if (inv == null) throw new IllegalArgumentException("unknown flight " + flightId);
        return inv;
    }

    /** A search result: the flight and the current price per seat. */
    public record FlightOffer(Flight flight, long seatPriceCents) {}
}
