package archetype.q07;

import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

public class Demo {
    private static void check(boolean cond, String msg) {
        if (!cond) throw new AssertionError(msg);
    }

    private static void drain(DocServer server, List<DocClient> clients) {
        boolean progressed = true;
        while (progressed) {
            progressed = false;
            for (DocClient c : clients) progressed |= c.pump() > 0;
        }
        for (DocClient c : clients) check(c.idle(), "client drained");
    }

    private static void converged(DocServer server, List<DocClient> clients, String msg) {
        drain(server, clients);
        for (DocClient c : clients) check(c.text().equals(server.text()), msg + ": " + c.text() + " vs " + server.text());
    }

    public static void main(String[] args) throws Exception {
        // TP1 holds for every pair of ops on a small document, including same-position ties and same-char deletes
        String base = "abcd";
        List<Op> ops = new ArrayList<>();
        for (int p = 0; p <= base.length(); p++) {
            ops.add(Op.insert(p, 'X', "s1"));
            ops.add(Op.insert(p, 'Y', "s2"));
        }
        for (int p = 0; p < base.length(); p++) {
            ops.add(Op.delete(p, "s1"));
            ops.add(Op.delete(p, "s2"));
        }
        int pairs = 0;
        for (Op a : ops) {
            for (Op b : ops) {
                if (a.site().equals(b.site())) continue;
                StringBuilder left = new StringBuilder(base);
                a.apply(left);
                Transformer.transform(b, a).apply(left);
                StringBuilder right = new StringBuilder(base);
                b.apply(right);
                Transformer.transform(a, b).apply(right);
                check(left.toString().equals(right.toString()), "TP1 violated for " + a + " and " + b);
                pairs++;
            }
        }
        check(pairs > 100, "property covered many pairs");

        // Two clients type at the same position concurrently: deterministic order by site id, both converge
        DocServer server = new DocServer();
        DocClient alice = new DocClient("alice", server);
        DocClient bob = new DocClient("bob", server);
        List<DocClient> room = List.of(alice, bob);
        alice.insert(0, 'a');
        alice.insert(1, 'b');
        alice.insert(2, 'c');
        converged(server, room, "seed text");
        check(server.text().equals("abc"), "seed");
        alice.insert(1, 'X');
        bob.insert(1, 'Y');
        converged(server, room, "same position inserts");
        check(server.text().equals("aXYbc"), "alice sorts before bob: " + server.text());

        // Concurrent delete of the same character removes it once; surrounding edits survive
        alice.delete(2);
        bob.delete(2);
        bob.insert(0, '>');
        converged(server, room, "duplicate delete");
        check(server.text().equals(">aXbc"), "one delete removed one char plus one insert: " + server.text());

        // A delayed client buffers several ops while others edit, then converges
        DocClient carol = new DocClient("carol", server);
        List<DocClient> three = List.of(alice, bob, carol);
        converged(server, three, "carol joined from snapshot");
        for (int i = 0; i < 5; i++) carol.insert(0, (char) ('0' + i));
        for (int i = 0; i < 5; i++) alice.insert(alice.text().length(), (char) ('p' + i));
        bob.delete(0);
        converged(server, three, "delayed delivery");
        check(server.revision() >= 15, "history grew");

        // Late joiner receives snapshot plus revision, then keeps up
        DocClient late = new DocClient("dave", server);
        check(late.text().equals(server.text()), "late joiner snapshot");
        late.insert(0, '!');
        List<DocClient> four = List.of(alice, bob, carol, late);
        converged(server, four, "late joiner edits");

        // Invalid positions are rejected locally and on the server
        try {
            alice.insert(999, 'Z');
            throw new AssertionError("out of range insert must fail");
        } catch (IllegalArgumentException expected) {
            // expected
        }
        try {
            server.submit(0, Op.delete(500, "evil"));
            throw new AssertionError("out of range delete must fail");
        } catch (IllegalArgumentException expected) {
            // expected
        }
        converged(server, four, "state intact after rejected ops");

        // Randomised interleavings on one thread: random edits and random delivery order
        for (int seed = 0; seed < 50; seed++) {
            Random rnd = new Random(seed);
            DocServer s = new DocServer();
            List<DocClient> cs = List.of(new DocClient("a", s), new DocClient("b", s), new DocClient("c", s));
            for (int step = 0; step < 60; step++) {
                DocClient c = cs.get(rnd.nextInt(3));
                int len = c.text().length();
                if (len > 0 && rnd.nextInt(3) == 0) c.delete(rnd.nextInt(len));
                else c.insert(rnd.nextInt(len + 1), (char) ('a' + rnd.nextInt(26)));
                if (rnd.nextBoolean()) cs.get(rnd.nextInt(3)).pump();
            }
            converged(s, cs, "random seed " + seed);
        }

        // Real threads editing concurrently, each also pumping its inbox
        DocServer shared = new DocServer();
        List<DocClient> editors = new ArrayList<>();
        for (int i = 0; i < 4; i++) editors.add(new DocClient("t" + i, shared));
        ExecutorService pool = Executors.newFixedThreadPool(editors.size());
        CountDownLatch start = new CountDownLatch(1);
        for (int i = 0; i < editors.size(); i++) {
            final DocClient c = editors.get(i);
            final Random rnd = new Random(100 + i); // each client is driven by exactly one thread
            pool.submit(() -> {
                start.await();
                for (int step = 0; step < 300; step++) {
                    int len = c.text().length();
                    if (len > 0 && rnd.nextInt(4) == 0) c.delete(rnd.nextInt(len));
                    else c.insert(rnd.nextInt(len + 1), (char) ('a' + rnd.nextInt(26)));
                    if (step % 3 == 0) c.pump();
                }
                return null;
            });
        }
        start.countDown();
        pool.shutdown();
        check(pool.awaitTermination(60, TimeUnit.SECONDS), "editors finished");
        converged(shared, editors, "threaded editing");

        System.out.println("OK");
    }
}
