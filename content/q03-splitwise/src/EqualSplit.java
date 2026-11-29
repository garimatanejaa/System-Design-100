package archetype.q03;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Equal split. Leftover cents go one each to the first participants, so shares differ by at most one cent. */
public final class EqualSplit implements SplitStrategy {
    private final List<String> participants;

    public EqualSplit(List<String> participants) {
        if (participants == null || participants.isEmpty()) throw new IllegalArgumentException("no participants");
        if (participants.stream().distinct().count() != participants.size()) throw new IllegalArgumentException("duplicate participant");
        this.participants = List.copyOf(participants);
    }

    @Override
    public Map<String, Long> shares(long totalCents) {
        int n = participants.size();
        long base = totalCents / n;
        long extra = totalCents % n;
        Map<String, Long> out = new LinkedHashMap<>();
        for (int i = 0; i < n; i++) out.put(participants.get(i), base + (i < extra ? 1 : 0));
        return out;
    }
}
