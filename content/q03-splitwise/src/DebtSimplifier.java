package archetype.q03;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.PriorityQueue;

/**
 * Settles a set of net balances with few payments. Positive balance = is owed money, negative = owes money.
 * Greedy: repeatedly match the largest debtor with the largest creditor. Each transfer zeroes at least one person,
 * so at most (people with nonzero balance - 1) transfers are produced. Minimum-transfer is NP-hard in general;
 * this is the standard practical heuristic.
 */
public final class DebtSimplifier {
    private DebtSimplifier() {}

    public static List<Transfer> simplify(Map<String, Long> netBalances) {
        PriorityQueue<Map.Entry<String, Long>> creditors = new PriorityQueue<>(Map.Entry.<String, Long>comparingByValue().reversed());
        PriorityQueue<Map.Entry<String, Long>> debtors = new PriorityQueue<>(Comparator.comparing(Map.Entry<String, Long>::getValue));
        for (Map.Entry<String, Long> e : netBalances.entrySet()) {
            if (e.getValue() > 0) creditors.add(new java.util.AbstractMap.SimpleEntry<>(e));
            else if (e.getValue() < 0) debtors.add(new java.util.AbstractMap.SimpleEntry<>(e));
        }
        List<Transfer> out = new ArrayList<>();
        while (!creditors.isEmpty() && !debtors.isEmpty()) {
            Map.Entry<String, Long> credit = creditors.poll();
            Map.Entry<String, Long> debt = debtors.poll();
            long amount = Math.min(credit.getValue(), -debt.getValue());
            out.add(new Transfer(debt.getKey(), credit.getKey(), amount));
            credit.setValue(credit.getValue() - amount);
            debt.setValue(debt.getValue() + amount);
            if (credit.getValue() > 0) creditors.add(credit);
            if (debt.getValue() < 0) debtors.add(debt);
        }
        return out;
    }
}
