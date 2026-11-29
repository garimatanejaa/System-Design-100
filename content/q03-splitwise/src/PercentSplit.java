package archetype.q03;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Percentage split. Percentages must total 100. Each share is floored to a cent and the leftover cents go to the
 * largest fractional remainders (largest remainder method), so shares always sum to the total.
 */
public final class PercentSplit implements SplitStrategy {
    private final Map<String, Double> percents;

    public PercentSplit(Map<String, Double> percents) {
        if (percents == null || percents.isEmpty()) throw new IllegalArgumentException("no participants");
        double sum = 0;
        for (double p : percents.values()) {
            if (p < 0) throw new IllegalArgumentException("negative percent");
            sum += p;
        }
        if (Math.abs(sum - 100.0) > 1e-9) throw new IllegalArgumentException("percentages sum to " + sum + ", expected 100");
        this.percents = new LinkedHashMap<>(percents);
    }

    @Override
    public Map<String, Long> shares(long totalCents) {
        Map<String, Long> out = new LinkedHashMap<>();
        Map<String, Double> remainder = new LinkedHashMap<>();
        long assigned = 0;
        for (Map.Entry<String, Double> e : percents.entrySet()) {
            double exact = totalCents * e.getValue() / 100.0;
            long floor = (long) Math.floor(exact + 1e-9);
            out.put(e.getKey(), floor);
            remainder.put(e.getKey(), exact - floor);
            assigned += floor;
        }
        long leftover = totalCents - assigned;
        while (leftover > 0) {
            String best = null;
            for (Map.Entry<String, Double> r : remainder.entrySet()) {
                if (best == null || r.getValue() > remainder.get(best)) best = r.getKey();
            }
            out.merge(best, 1L, Long::sum);
            remainder.put(best, -1.0); // each person gains at most one leftover cent
            leftover--;
        }
        return out;
    }
}
