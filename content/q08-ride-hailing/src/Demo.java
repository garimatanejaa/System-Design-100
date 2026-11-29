package archetype.q08;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

public class Demo {
    private static final Location CENTER = new Location(12.9716, 77.5946);

    private static void check(boolean cond, String msg) {
        if (!cond) throw new AssertionError(msg);
    }

    private static Location north(double km) {
        return new Location(CENTER.lat() + km / 111.0, CENTER.lng());
    }

    private static void expectIllegal(Runnable r, String msg) {
        try {
            r.run();
        } catch (IllegalStateException | IllegalArgumentException expected) {
            return;
        }
        throw new AssertionError(msg);
    }

    public static void main(String[] args) throws Exception {
        PricingPolicy pricing = new StandardPricing();
        RideService svc = new RideService(pricing, 5.0);

        // Geo lookup: nearest first, radius respected, far drivers excluded
        svc.goOnline("d1", north(0.5));
        svc.goOnline("d2", north(2.0));
        svc.goOnline("d3", north(4.0));
        svc.goOnline("far", north(30.0));
        List<GeoGrid.Candidate> near = svc.nearbyDrivers(CENTER, 5.0, 10);
        check(near.size() == 3 && near.get(0).driverId().equals("d1") && near.get(2).driverId().equals("d3"), "nearest first within radius");
        check(svc.nearbyDrivers(CENTER, 5.0, 2).size() == 2, "limit honoured");
        check(svc.nearbyDrivers(CENTER, 1.0, 10).size() == 1, "smaller radius");

        // Moving a driver across cells updates the index
        svc.updateLocation("d3", north(0.2));
        check(svc.nearbyDrivers(CENTER, 5.0, 10).get(0).driverId().equals("d3"), "location update moves driver between cells");
        svc.updateLocation("d3", north(4.0));

        // Offline drivers are not matched
        svc.goOffline("d1");
        check(svc.nearbyDrivers(CENTER, 5.0, 10).size() == 2, "offline driver leaves the grid");
        svc.goOnline("d1", north(0.5));

        // Full trip: nearest driver, valid state machine, fare from the pricing policy
        Location dropoff = north(8.0);
        Trip t1 = svc.requestRide("rider1", CENTER, dropoff);
        check(t1.driverId().equals("d1") && t1.state() == TripState.OFFERED, "nearest driver offered");
        check(svc.driverState("d1") == DriverState.RESERVED && svc.nearbyDrivers(CENTER, 5.0, 10).size() == 2, "reserved driver is out of the pool");
        expectIllegal(() -> svc.start(t1.id, "d1"), "cannot start before accept and arrive");
        expectIllegal(() -> svc.accept(t1.id, "d2"), "only the offered driver may accept");
        svc.accept(t1.id, "d1");
        svc.arrive(t1.id, "d1");
        svc.start(t1.id, "d1");
        check(t1.state() == TripState.IN_PROGRESS && svc.driverState("d1") == DriverState.ON_TRIP, "in progress");
        expectIllegal(() -> svc.cancel(t1.id, "rider1"), "cannot cancel a trip in progress");
        long fare = svc.complete(t1.id, "d1", 20);
        double km = CENTER.distanceKm(dropoff);
        long expected = 250 + Math.round(120 * km) + Math.round(30 * 20.0);
        check(fare == expected && t1.fare() == fare && t1.surge == 1.0, "fare = base + distance + time: " + fare + " vs " + expected);
        check(t1.state() == TripState.COMPLETED && svc.driverState("d1") == DriverState.AVAILABLE, "driver freed at dropoff");
        check(svc.nearbyDrivers(dropoff, 0.5, 5).size() == 1 && svc.nearbyDrivers(dropoff, 0.5, 5).get(0).driverId().equals("d1"), "driver re-indexed at dropoff");
        check(pricing.fare(0.1, 1, 1.0) == 500, "minimum fare applies");

        // Rider with an active trip cannot request another; free after completion
        Trip t2 = svc.requestRide("rider2", CENTER, north(3.0));
        expectIllegal(() -> svc.requestRide("rider2", CENTER, north(3.0)), "one active trip per rider");
        svc.cancel(t2.id, "rider2");
        svc.goOffline(t2.driverId());

        // Decline re-offers to the next nearest; exhausting drivers cancels the trip
        RideService svc2 = new RideService(pricing, 5.0);
        svc2.goOnline("a", north(1.0));
        svc2.goOnline("b", north(2.0));
        Trip t3 = svc2.requestRide("rider3", CENTER, north(6.0));
        check(t3.driverId().equals("a"), "a offered first");
        check(svc2.decline(t3.id, "a") && t3.driverId().equals("b"), "re-offered to b");
        check(svc2.driverState("a") == DriverState.AVAILABLE, "decliner returns to the pool");
        check(!svc2.decline(t3.id, "b") && t3.state() == TripState.CANCELLED, "no one left: cancelled");
        check(svc2.driverState("b") == DriverState.AVAILABLE, "second decliner freed");
        Trip t3b = svc2.requestRide("rider3", CENTER, north(6.0));
        check(t3b.driverId().equals("a"), "rider can request again after a failed trip");

        // Cancellation fee only after a driver accepted
        check(svc2.cancel(t3b.id, "rider3") == 0, "free cancel while only offered");
        Trip t4 = svc2.requestRide("rider4", CENTER, north(6.0));
        svc2.accept(t4.id, t4.driverId());
        check(svc2.cancel(t4.id, "rider4") == pricing.cancellationFee(), "fee after accept");
        check(svc2.driverState("a") == DriverState.AVAILABLE && svc2.driverState("b") == DriverState.AVAILABLE, "drivers freed after cancel");
        expectIllegal(() -> svc2.accept(t4.id, "a"), "cancelled trip cannot be accepted");

        // No drivers: request fails and leaves no residue
        RideService empty = new RideService(pricing, 2.0);
        empty.goOnline("remote", north(50.0));
        try {
            empty.requestRide("lonely", CENTER, north(1.0));
            throw new AssertionError("expected no driver");
        } catch (NoDriverAvailableException expectedFailure) {
            // expected
        }
        empty.goOnline("near", north(1.0));
        check(empty.requestRide("lonely", CENTER, north(1.0)).driverId().equals("near"), "rider usable after failure");

        // Surge rises when open requests outnumber nearby drivers
        RideService surge = new RideService(pricing, 5.0);
        surge.goOnline("s1", north(1.0));
        surge.goOnline("s2", north(1.5));
        Trip q1 = surge.requestRide("r1", CENTER, north(4.0));
        Trip q2 = surge.requestRide("r2", CENTER, north(4.0));
        check(q1.surge == 1.0 && q2.surge == 1.5, "surge 1.0 then 1.5: " + q1.surge + ", " + q2.surge);
        check(pricing.surge(10, 0) == 3.0 && pricing.surge(100, 2) == 3.0 && pricing.surge(1, 5) == 1.0, "surge is capped and floored");

        // Concurrency: 40 riders race for 10 drivers; each driver is given to exactly one rider
        RideService busy = new RideService(pricing, 5.0);
        for (int i = 0; i < 10; i++) busy.goOnline("c" + i, north(0.1 * i));
        ExecutorService pool = Executors.newFixedThreadPool(16);
        CountDownLatch go = new CountDownLatch(1);
        List<Future<String>> results = new ArrayList<>();
        for (int i = 0; i < 40; i++) {
            final String rider = "cr" + i;
            Callable<String> job = () -> {
                go.await();
                try {
                    return busy.requestRide(rider, CENTER, north(5.0)).driverId();
                } catch (NoDriverAvailableException e) {
                    return null;
                }
            };
            results.add(pool.submit(job));
        }
        go.countDown();
        Set<String> assigned = new HashSet<>();
        int matched = 0;
        for (Future<String> f : results) {
            String d = f.get(30, TimeUnit.SECONDS);
            if (d != null) {
                matched++;
                check(assigned.add(d), "driver " + d + " double booked");
            }
        }
        check(matched == 10 && assigned.size() == 10, "exactly the 10 drivers were matched: " + matched);

        // Concurrency: accept racing cancel leaves exactly one winner and a consistent driver
        for (int round = 0; round < 200; round++) {
            RideService race = new RideService(pricing, 5.0);
            race.goOnline("x", north(1.0));
            Trip t = race.requestRide("rx", CENTER, north(3.0));
            CountDownLatch gate = new CountDownLatch(1);
            Future<Boolean> accepted = pool.submit(() -> {
                gate.await();
                try {
                    race.accept(t.id, "x");
                    return true;
                } catch (IllegalStateException lost) {
                    return false;
                }
            });
            Future<Boolean> cancelled = pool.submit(() -> {
                gate.await();
                race.cancel(t.id, "rx");
                return true;
            });
            gate.countDown();
            accepted.get(10, TimeUnit.SECONDS);
            cancelled.get(10, TimeUnit.SECONDS);
            check(t.state() == TripState.CANCELLED && race.driverState("x") == DriverState.AVAILABLE, "race round " + round + " ended consistent");
        }
        pool.shutdown();

        System.out.println("OK");
    }
}
