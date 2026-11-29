package archetype.q03;

import java.util.Map;

/** Immutable record of who paid and what each participant's share is. Shares sum to the total. */
public record Expense(String id, String payer, long totalCents, String description, Map<String, Long> shares) {
    public Expense {
        long sum = shares.values().stream().mapToLong(Long::longValue).sum();
        if (sum != totalCents) throw new IllegalArgumentException("shares sum to " + sum + ", total is " + totalCents);
        shares = Map.copyOf(shares);
    }
}
