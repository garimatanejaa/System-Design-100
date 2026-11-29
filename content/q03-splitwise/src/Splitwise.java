package archetype.q03;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Expense-sharing service. Keeps a pairwise net-debt ledger: owes.get(a).get(b) &gt; 0 means a owes b that many cents.
 * Opposite debts are netted on every update, so only one direction is ever stored per pair.
 * Thread-safe: all public methods synchronize on one lock, because an expense touches several ledger cells that must
 * change together. Money is held as long cents to avoid floating point drift.
 */
public final class Splitwise {
    private final Set<String> users = new HashSet<>();
    private final Map<String, Map<String, Long>> owes = new HashMap<>();
    private final List<Expense> expenses = new ArrayList<>();
    private int nextExpenseId = 1;

    public synchronized void addUser(String userId) {
        if (userId == null || userId.isBlank()) throw new IllegalArgumentException("user id required");
        users.add(userId);
    }

    public synchronized Expense addExpense(String payer, long totalCents, String description, SplitStrategy strategy) {
        if (totalCents <= 0) throw new IllegalArgumentException("amount must be positive");
        requireUser(payer);
        Map<String, Long> shares = strategy.shares(totalCents);
        for (String u : shares.keySet()) requireUser(u);
        Expense expense = new Expense("e" + nextExpenseId++, payer, totalCents, description, shares);
        for (Map.Entry<String, Long> share : expense.shares().entrySet()) {
            if (!share.getKey().equals(payer) && share.getValue() > 0) adjust(share.getKey(), payer, share.getValue());
        }
        expenses.add(expense);
        return expense;
    }

    /** {@code from} pays {@code to} cash outside the app; reduces what from owes (or flips the debt if overpaid). */
    public synchronized void settle(String from, String to, long cents) {
        if (cents <= 0) throw new IllegalArgumentException("amount must be positive");
        requireUser(from);
        requireUser(to);
        if (from.equals(to)) throw new IllegalArgumentException("cannot settle with self");
        adjust(to, from, cents);
    }

    /** Positive: {@code a} owes {@code b}. Negative: b owes a. */
    public synchronized long balanceBetween(String a, String b) {
        return owes.getOrDefault(a, Map.of()).getOrDefault(b, 0L) - owes.getOrDefault(b, Map.of()).getOrDefault(a, 0L);
    }

    /** Net position per user: positive means the group owes them, negative means they owe the group. */
    public synchronized Map<String, Long> netBalances() {
        Map<String, Long> net = new HashMap<>();
        for (String u : users) net.put(u, 0L);
        for (Map.Entry<String, Map<String, Long>> debtor : owes.entrySet()) {
            for (Map.Entry<String, Long> debt : debtor.getValue().entrySet()) {
                net.merge(debtor.getKey(), -debt.getValue(), Long::sum);
                net.merge(debt.getKey(), debt.getValue(), Long::sum);
            }
        }
        return net;
    }

    public synchronized List<Transfer> simplifiedSettlement() {
        return DebtSimplifier.simplify(netBalances());
    }

    public synchronized List<Expense> expenses() {
        return List.copyOf(expenses);
    }

    /** Records that {@code debtor} owes {@code creditor} an extra amount, netting against the opposite direction. */
    private void adjust(String debtor, String creditor, long cents) {
        long opposite = owes.getOrDefault(creditor, Map.of()).getOrDefault(debtor, 0L);
        long offset = Math.min(opposite, cents);
        if (offset > 0) put(creditor, debtor, opposite - offset);
        long remaining = cents - offset;
        if (remaining > 0) put(debtor, creditor, owes.getOrDefault(debtor, Map.of()).getOrDefault(creditor, 0L) + remaining);
    }

    private void put(String from, String to, long cents) {
        if (cents == 0) {
            Map<String, Long> row = owes.get(from);
            if (row != null) row.remove(to);
        } else {
            owes.computeIfAbsent(from, k -> new HashMap<>()).put(to, cents);
        }
    }

    private void requireUser(String id) {
        if (!users.contains(id)) throw new IllegalArgumentException("unknown user: " + id);
    }
}
