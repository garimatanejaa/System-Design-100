package archetype.q08;

import java.util.EnumMap;
import java.util.EnumSet;
import java.util.Map;
import java.util.Set;

/** Trip lifecycle. Each state declares exactly which states may follow it. */
public enum TripState {
    OFFERED, ACCEPTED, ARRIVED, IN_PROGRESS, COMPLETED, CANCELLED;

    private static final Map<TripState, Set<TripState>> NEXT = new EnumMap<>(TripState.class);

    static {
        NEXT.put(OFFERED, EnumSet.of(ACCEPTED, CANCELLED));
        NEXT.put(ACCEPTED, EnumSet.of(ARRIVED, CANCELLED));
        NEXT.put(ARRIVED, EnumSet.of(IN_PROGRESS, CANCELLED));
        NEXT.put(IN_PROGRESS, EnumSet.of(COMPLETED));
        NEXT.put(COMPLETED, EnumSet.noneOf(TripState.class));
        NEXT.put(CANCELLED, EnumSet.noneOf(TripState.class));
    }

    public boolean canGoTo(TripState next) {
        return NEXT.get(this).contains(next);
    }

    public boolean isOpenRequest() {
        return this == OFFERED || this == ACCEPTED || this == ARRIVED;
    }

    public boolean isTerminal() {
        return this == COMPLETED || this == CANCELLED;
    }
}
