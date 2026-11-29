package archetype.q08;

import java.util.HashSet;
import java.util.Set;

/** One ride. State changes are synchronized and validated against the TripState machine. */
public final class Trip {
    public final String id;
    public final String rider;
    public final Location pickup;
    public final Location dropoff;
    public final double surge;
    private TripState state = TripState.OFFERED;
    private String driverId;
    private long fare;
    private final Set<String> declined = new HashSet<>();

    Trip(String id, String rider, Location pickup, Location dropoff, double surge) {
        this.id = id;
        this.rider = rider;
        this.pickup = pickup;
        this.dropoff = dropoff;
        this.surge = surge;
    }

    synchronized void moveTo(TripState next) {
        if (!state.canGoTo(next)) throw new IllegalStateException(state + " cannot move to " + next);
        state = next;
    }

    public synchronized TripState state() { return state; }
    public synchronized String driverId() { return driverId; }
    public synchronized long fare() { return fare; }
    synchronized void assign(String driver) { this.driverId = driver; }
    synchronized void settle(long amount) { this.fare = amount; }
    synchronized Set<String> declinedCopy() { return new HashSet<>(declined); }
    synchronized void markDeclined(String driver) { declined.add(driver); }
}
