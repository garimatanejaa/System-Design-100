package archetype.q04;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

public class Demo {
    static final class TestClock extends Clock {
        private volatile Instant now = Instant.parse("2026-03-01T08:00:00Z");
        void advance(Duration d) { now = now.plus(d); }
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return this; }
        @Override public Instant instant() { return now; }
    }

    private static void check(boolean cond, String msg) {
        if (!cond) throw new AssertionError(msg);
    }

    private static List<String> seats(int n) {
        List<String> out = new ArrayList<>();
        for (int i = 1; i <= n; i++) out.add(i + "A");
        return out;
    }

    public static void main(String[] args) throws Exception {
        TestClock clock = new TestClock();
        boolean[] cardOk = {true};
        long[] charged = {0};
        Runnable[] chargeHook = {() -> { }};
        BookingService svc = new BookingService(new DynamicPricing(), new PaymentGateway() {
            public boolean charge(String u, long c) { chargeHook[0].run(); if (cardOk[0]) charged[0] += c; return cardOk[0]; }
            public void refund(String u, long c) { charged[0] -= c; }
        }, clock);
        Instant dep = Instant.parse("2026-04-15T10:00:00Z"); // 45 days out: early-bird discount
        svc.addFlight(new Flight("AI101", "DEL", "BOM", dep, 10000, seats(10)));
        svc.addFlight(new Flight("6E202", "DEL", "BOM", dep.plusSeconds(3600), 8000, seats(2)));
        svc.addFlight(new Flight("AI303", "DEL", "GOA", dep, 9000, seats(10)));

        // Search: route + day filter, cheapest first, early-bird price = 10000 * 0.9
        List<BookingService.FlightOffer> offers = svc.search("DEL", "BOM", LocalDate.of(2026, 4, 15), 1);
        check(offers.size() == 2 && offers.get(0).flight().id().equals("6E202"), "cheapest first: " + offers);
        check(offers.get(0).seatPriceCents() == 7200 && offers.get(1).seatPriceCents() == 9000, "early bird pricing");
        check(svc.search("DEL", "BOM", LocalDate.of(2026, 4, 16), 1).isEmpty(), "wrong day");
        check(svc.search("DEL", "BOM", LocalDate.of(2026, 4, 15), 3).size() == 1, "party size filter");

        // Hold blocks others, locks price, and confirms into a booking
        Hold h = svc.hold("alice", "AI101", List.of("1A", "2A"));
        check(h.totalCents() == 18000, "hold total " + h.totalCents());
        check(svc.availableSeats("AI101") == 8, "seats held");
        try { svc.hold("bob", "AI101", List.of("2A", "3A")); throw new AssertionError("held seat granted"); } catch (SeatUnavailableException expected) { /* ok */ }
        check(svc.availableSeats("AI101") == 8, "failed hold changes nothing");
        Booking b = svc.confirm("alice", h);
        check(b.paidCents() == 18000 && b.seatIds().equals(List.of("1A", "2A")), "booking");
        check(svc.availableSeats("AI101") == 8, "booked seats stay taken");

        // Price rises with occupancy: 2 of 10 taken -> 10000 * 1.1 * 0.9
        check(svc.search("DEL", "GOA", LocalDate.of(2026, 4, 15), 1).get(0).seatPriceCents() == 8100, "base GOA");
        check(svc.search("DEL", "BOM", LocalDate.of(2026, 4, 15), 1).stream().filter(o -> o.flight().id().equals("AI101")).findFirst().get().seatPriceCents() == 9900, "occupancy surcharge");

        // Hold expiry frees seats; late confirm fails
        Hold slow = svc.hold("carol", "AI101", List.of("5A"));
        clock.advance(BookingService.HOLD_TTL);
        check(svc.availableSeats("AI101") == 8, "expired hold released");
        try { svc.confirm("carol", slow); throw new AssertionError("expired hold confirmed"); } catch (HoldExpiredException expected) { /* ok */ }
        Hold again = svc.hold("dave", "AI101", List.of("5A"));
        check(again.seatIds().equals(List.of("5A")), "seat reusable after expiry");

        // Declined payment keeps the hold, explicit release frees it
        cardOk[0] = false;
        try { svc.confirm("dave", again); throw new AssertionError("declined payment confirmed"); } catch (IllegalStateException expected) { /* ok */ }
        cardOk[0] = true;
        svc.release(again);
        check(svc.availableSeats("AI101") == 8, "release frees seats");

        // Hold expires while the payment is in flight: charge is refunded, seats not sold
        Hold racing = svc.hold("erin", "AI101", List.of("8A"));
        long before = charged[0];
        chargeHook[0] = () -> clock.advance(BookingService.HOLD_TTL);
        try { svc.confirm("erin", racing); throw new AssertionError("expired-in-flight hold confirmed"); } catch (IllegalStateException expected) { /* ok */ }
        chargeHook[0] = () -> { };
        check(charged[0] == before, "charge refunded after expiry during payment");
        check(svc.availableSeats("AI101") == 8, "seat 8A free again");

        // Cancel returns seats and refunds; double cancel is a no-op
        long paidBefore = charged[0];
        check(svc.cancel(b.id()) && !svc.cancel(b.id()), "cancel once");
        check(charged[0] == paidBefore - 18000, "cancel refunds the paid amount once");
        check(svc.availableSeats("AI101") == 10, "cancelled seats back");

        // Validation
        try { svc.hold("x", "AI101", List.of("99Z")); throw new AssertionError("unknown seat"); } catch (IllegalArgumentException expected) { /* ok */ }
        try { svc.hold("x", "AI101", List.of("1A", "1A")); throw new AssertionError("duplicate seats"); } catch (IllegalArgumentException expected) { /* ok */ }
        try { svc.hold("x", "NOPE", List.of("1A")); throw new AssertionError("unknown flight"); } catch (IllegalArgumentException expected) { /* ok */ }

        // Concurrency: 32 shoppers fight for one seat, exactly one wins
        AtomicInteger winners = new AtomicInteger();
        ExecutorService pool = Executors.newFixedThreadPool(16);
        CountDownLatch go = new CountDownLatch(1);
        for (int i = 0; i < 32; i++) {
            String user = "u" + i;
            pool.submit(() -> {
                go.await();
                try {
                    svc.hold(user, "AI101", List.of("7A"));
                    winners.incrementAndGet();
                } catch (SeatUnavailableException lost) { /* expected for the losers */ }
                return null;
            });
        }
        go.countDown();
        pool.shutdown();
        check(pool.awaitTermination(30, TimeUnit.SECONDS), "workers finished");
        check(winners.get() == 1, "exactly one winner, got " + winners.get());

        System.out.println("q04 OK");
    }
}
