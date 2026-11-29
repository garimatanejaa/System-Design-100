package archetype.q03;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

public class Demo {
    private static void check(boolean cond, String msg) {
        if (!cond) throw new AssertionError(msg);
    }

    private static Splitwise group(String... names) {
        Splitwise sw = new Splitwise();
        for (String n : names) sw.addUser(n);
        return sw;
    }

    private static long sum(Map<String, Long> m) {
        return m.values().stream().mapToLong(Long::longValue).sum();
    }

    public static void main(String[] args) throws Exception {
        // Equal split with leftover cents: 100.00 / 3
        Map<String, Long> eq = new EqualSplit(List.of("a", "b", "c")).shares(10000);
        check(eq.get("a") == 3334 && eq.get("b") == 3333 && eq.get("c") == 3333 && sum(eq) == 10000, "equal " + eq);

        // Exact split must add up
        Map<String, Long> exact = new LinkedHashMap<>();
        exact.put("a", 2000L);
        exact.put("b", 3000L);
        check(sum(new ExactSplit(exact).shares(5000)) == 5000, "exact ok");
        try { new ExactSplit(exact).shares(5001); throw new AssertionError("bad exact accepted"); } catch (IllegalArgumentException expected) { /* ok */ }

        // Percent split with remainders: 33.33 / 33.33 / 33.34 of 100.00 and 1/3 splits of 1 cent
        Map<String, Double> pct = new LinkedHashMap<>();
        pct.put("a", 50.0);
        pct.put("b", 30.0);
        pct.put("c", 20.0);
        Map<String, Long> ps = new PercentSplit(pct).shares(10001);
        check(sum(ps) == 10001 && ps.get("a") == 5001 && ps.get("b") == 3000 && ps.get("c") == 2000, "percent " + ps);
        Map<String, Double> thirds = new LinkedHashMap<>();
        thirds.put("a", 100.0 / 3);
        thirds.put("b", 100.0 / 3);
        thirds.put("c", 100.0 - 2 * (100.0 / 3));
        check(sum(new PercentSplit(thirds).shares(100)) == 100, "thirds sum");
        pct.put("c", 10.0);
        try { new PercentSplit(pct); throw new AssertionError("bad percent accepted"); } catch (IllegalArgumentException expected) { /* ok */ }

        // Ledger: A pays 90 for A,B,C -> B and C owe A 30 each
        Splitwise sw = group("A", "B", "C", "D");
        sw.addExpense("A", 9000, "dinner", new EqualSplit(List.of("A", "B", "C")));
        check(sw.balanceBetween("B", "A") == 3000 && sw.balanceBetween("A", "B") == -3000, "B owes A");
        check(sw.balanceBetween("C", "A") == 3000, "C owes A");

        // Netting: B pays 50 for B and A -> A owes B 25, nets against the 30 B owes A
        sw.addExpense("B", 5000, "taxi", new EqualSplit(List.of("A", "B")));
        check(sw.balanceBetween("B", "A") == 500, "netted, B owes A 5.00, got " + sw.balanceBetween("B", "A"));

        // Partial settlement and overpayment flip
        sw.settle("B", "A", 200);
        check(sw.balanceBetween("B", "A") == 300, "after partial settle");
        sw.settle("B", "A", 1000);
        check(sw.balanceBetween("A", "B") == 700, "overpay flips direction");

        // Net balances always sum to zero; simplification clears everyone with few transfers
        Map<String, Long> net = sw.netBalances();
        check(sum(net) == 0, "net sums to zero");
        List<Transfer> plan = sw.simplifiedSettlement();
        check(plan.size() <= 2, "at most n-1 transfers, got " + plan);
        for (Transfer t : plan) sw.settle(t.from(), t.to(), t.cents());
        for (long v : sw.netBalances().values()) check(v == 0, "settled to zero");

        // Chain A->B->C collapses to a single transfer
        Map<String, Long> chain = new LinkedHashMap<>();
        chain.put("A", -1000L);
        chain.put("B", 0L);
        chain.put("C", 1000L);
        check(DebtSimplifier.simplify(chain).equals(List.of(new Transfer("A", "C", 1000))), "chain collapses");

        // Validation
        try { sw.addExpense("A", 100, "x", new EqualSplit(List.of("A", "ghost"))); throw new AssertionError("unknown user accepted"); } catch (IllegalArgumentException expected) { /* ok */ }
        try { sw.addExpense("A", 0, "x", new EqualSplit(List.of("A"))); throw new AssertionError("zero amount accepted"); } catch (IllegalArgumentException expected) { /* ok */ }
        check(sw.expenses().size() == 2, "failed expenses not recorded");

        // Concurrency: many threads adding expenses keep the ledger consistent
        Splitwise busy = group("A", "B", "C");
        ExecutorService pool = Executors.newFixedThreadPool(8);
        for (int t = 0; t < 8; t++) {
            pool.submit(() -> {
                for (int i = 0; i < 500; i++) busy.addExpense("A", 300, "snack", new EqualSplit(List.of("A", "B", "C")));
                return null;
            });
        }
        pool.shutdown();
        check(pool.awaitTermination(30, TimeUnit.SECONDS), "workers finished");
        check(busy.expenses().size() == 4000, "all expenses recorded");
        check(busy.balanceBetween("B", "A") == 100L * 4000 && busy.balanceBetween("C", "A") == 100L * 4000, "balances exact");
        check(sum(busy.netBalances()) == 0, "net zero under concurrency");

        System.out.println("q03 OK");
    }
}
