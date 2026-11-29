package archetype.q03;

import java.util.Map;

/** Decides how an expense total (in cents) is divided. The returned shares always sum to exactly the total. */
public interface SplitStrategy {
    Map<String, Long> shares(long totalCents);
}
