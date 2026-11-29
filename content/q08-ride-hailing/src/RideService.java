package archetype.q08;

import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

/**
 * Dispatch and trip orchestration. Matching walks the nearest drivers from the GeoGrid and claims one with a
 * compare-and-set on its state, so two concurrent requests can never get the same driver; the Trip state machine
 * is the arbiter for accept versus cancel races. Thread-safe: no global lock, only per-driver CAS, per-trip
 * monitors and concurrent maps.
 */
public final class RideService {
    private final PricingPolicy pricing;
    private final double radiusKm;
    private final GeoGrid grid = new GeoGrid(0.01);
    private final ConcurrentHashMap<String, Driver> drivers = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Trip> trips = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<Long, AtomicInteger> openRequests = new ConcurrentHashMap<>();
    private final Set<String> ridersWithTrip = ConcurrentHashMap.newKeySet();
    private final AtomicLong tripSeq = new AtomicLong();

    public RideService(PricingPolicy pricing, double radiusKm) {
        this.pricing = pricing;
        this.radiusKm = radiusKm;
    }

    public void goOnline(String driverId, Location loc) {
        Driver d = drivers.computeIfAbsent(driverId, Driver::new);
        if (!d.transition(DriverState.OFFLINE, DriverState.AVAILABLE)) throw new IllegalStateException("driver not offline");
        d.moveTo(loc);
        grid.update(driverId, loc);
    }

    public void goOffline(String driverId) {
        Driver d = driver(driverId);
        if (!d.transition(DriverState.AVAILABLE, DriverState.OFFLINE)) throw new IllegalStateException("driver busy or already offline");
        grid.remove(driverId);
    }

    public void updateLocation(String driverId, Location loc) {
        Driver d = driver(driverId);
        d.moveTo(loc);
        if (d.state() == DriverState.AVAILABLE) grid.update(driverId, loc);
    }

    public List<GeoGrid.Candidate> nearbyDrivers(Location center, double km, int limit) {
        return grid.nearby(center, km, limit);
    }

    public DriverState driverState(String driverId) {
        return driver(driverId).state();
    }

    public Trip requestRide(String rider, Location pickup, Location dropoff) {
        if (!ridersWithTrip.add(rider)) throw new IllegalStateException(rider + " already has an active trip");
        AtomicInteger demand = openRequests.computeIfAbsent(grid.key(pickup), k -> new AtomicInteger());
        int open = demand.incrementAndGet();
        boolean ok = false;
        try {
            double surge = pricing.surge(open, grid.nearby(pickup, radiusKm, Integer.MAX_VALUE).size());
            Trip trip = new Trip("trip-" + tripSeq.incrementAndGet(), rider, pickup, dropoff, surge);
            if (!offer(trip)) throw new NoDriverAvailableException("no driver within " + radiusKm + " km");
            trips.put(trip.id, trip);
            ok = true;
            return trip;
        } finally {
            if (!ok) {
                demand.decrementAndGet();
                ridersWithTrip.remove(rider);
            }
        }
    }

    /** Claims the nearest driver not yet declined. The CAS decides; stale grid entries simply fail it. */
    private boolean offer(Trip trip) {
        Set<String> skip = trip.declinedCopy();
        for (GeoGrid.Candidate c : grid.nearby(trip.pickup, radiusKm, Integer.MAX_VALUE)) {
            if (skip.contains(c.driverId())) continue;
            Driver d = drivers.get(c.driverId());
            if (!d.transition(DriverState.AVAILABLE, DriverState.RESERVED)) continue;
            grid.remove(d.id);
            synchronized (trip) {
                if (trip.state() == TripState.OFFERED) {
                    trip.assign(d.id);
                    return true;
                }
            }
            release(d);
            return false;
        }
        return false;
    }

    public void accept(String tripId, String driverId) {
        Trip t = ownedBy(tripId, driverId);
        t.moveTo(TripState.ACCEPTED);
        if (!driver(driverId).transition(DriverState.RESERVED, DriverState.ON_TRIP)) throw new IllegalStateException("driver lost reservation");
    }

    /** Returns true if the trip was re-offered to another driver, false if it ran out of drivers and was cancelled. */
    public boolean decline(String tripId, String driverId) {
        Trip t = ownedBy(tripId, driverId);
        synchronized (t) {
            if (t.state() != TripState.OFFERED) throw new IllegalStateException("nothing to decline");
            t.markDeclined(driverId);
            t.assign(null);
        }
        release(driver(driverId));
        if (offer(t)) return true;
        try {
            t.moveTo(TripState.CANCELLED);
        } catch (IllegalStateException alreadyCancelled) {
            return false;
        }
        closeRequest(t);
        ridersWithTrip.remove(t.rider);
        return false;
    }

    public void arrive(String tripId, String driverId) {
        ownedBy(tripId, driverId).moveTo(TripState.ARRIVED);
    }

    public void start(String tripId, String driverId) {
        Trip t = ownedBy(tripId, driverId);
        t.moveTo(TripState.IN_PROGRESS);
        closeRequest(t);
    }

    public long complete(String tripId, String driverId, double minutes) {
        Trip t = ownedBy(tripId, driverId);
        t.moveTo(TripState.COMPLETED);
        long fare = pricing.fare(t.pickup.distanceKm(t.dropoff), minutes, t.surge);
        t.settle(fare);
        Driver d = driver(driverId);
        d.moveTo(t.dropoff);
        release(d);
        ridersWithTrip.remove(t.rider);
        return fare;
    }

    /** Rider or driver cancels. Returns the fee charged to the rider: free until a driver accepts. */
    public long cancel(String tripId, String actor) {
        Trip t = trip(tripId);
        boolean byRider = actor.equals(t.rider);
        TripState before;
        synchronized (t) {
            if (!byRider && !actor.equals(t.driverId())) throw new IllegalArgumentException(actor + " is not part of " + tripId);
            before = t.state();
            t.moveTo(TripState.CANCELLED);
        }
        closeRequest(t);
        String driverId = t.driverId();
        if (driverId != null) release(driver(driverId));
        ridersWithTrip.remove(t.rider);
        return byRider && before != TripState.OFFERED ? pricing.cancellationFee() : 0;
    }

    public Trip trip(String tripId) {
        Trip t = trips.get(tripId);
        if (t == null) throw new IllegalArgumentException("unknown trip " + tripId);
        return t;
    }

    private Trip ownedBy(String tripId, String driverId) {
        Trip t = trip(tripId);
        if (!driverId.equals(t.driverId())) throw new IllegalArgumentException(driverId + " is not assigned to " + tripId);
        return t;
    }

    private Driver driver(String id) {
        Driver d = drivers.get(id);
        if (d == null) throw new IllegalArgumentException("unknown driver " + id);
        return d;
    }

    private void release(Driver d) {
        while (true) {
            DriverState s = d.state();
            if (s != DriverState.RESERVED && s != DriverState.ON_TRIP) return;
            if (d.transition(s, DriverState.AVAILABLE)) break;
        }
        grid.update(d.id, d.location());
    }

    private void closeRequest(Trip t) {
        openRequests.get(grid.key(t.pickup)).decrementAndGet();
    }
}
