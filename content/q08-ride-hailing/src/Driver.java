package archetype.q08;

import java.util.concurrent.atomic.AtomicReference;

/** Driver identity plus an atomic availability state: the compare-and-set on it is what prevents double booking. */
final class Driver {
    final String id;
    private final AtomicReference<DriverState> state = new AtomicReference<>(DriverState.OFFLINE);
    private volatile Location location;

    Driver(String id) {
        this.id = id;
    }

    boolean transition(DriverState from, DriverState to) {
        return state.compareAndSet(from, to);
    }

    DriverState state() {
        return state.get();
    }

    Location location() {
        return location;
    }

    void moveTo(Location loc) {
        this.location = loc;
    }
}
