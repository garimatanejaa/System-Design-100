package archetype.q03;

import java.util.LinkedHashMap;
import java.util.Map;

/** Caller states each person's amount in cents; the amounts must add up to the total. */
public final class ExactSplit implements SplitStrategy {
    private final Map<String, Long> amounts;

    public ExactSplit(Map<String, Long> amounts) {
        if (amounts == null || amounts.isEmpty()) throw new IllegalArgumentException("no participants");
        for (long v : amounts.values()) if (v < 0) throw new IllegalArgumentException("negative share");
        this.amounts = new LinkedHashMap<>(amounts);
    }

    @Override
    public Map<String, Long> shares(long totalCents) {
        long sum = amounts.values().stream().mapToLong(Long::longValue).sum();
        if (sum != totalCents) throw new IllegalArgumentException("exact amounts sum to " + sum + ", expected " + totalCents);
        return new LinkedHashMap<>(amounts);
    }
}
