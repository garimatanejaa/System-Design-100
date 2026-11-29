package archetype.q05;

import java.time.Clock;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

public class Demo {
    private static void check(boolean cond, String msg) {
        if (!cond) throw new AssertionError(msg);
    }

    private static void expectIllegal(Runnable r, String what) {
        try {
            r.run();
        } catch (IllegalArgumentException expected) {
            return;
        }
        throw new AssertionError("expected rejection: " + what);
    }

    public static void main(String[] args) throws Exception {
        ChatService chat = new ChatService(Clock.system(ZoneOffset.UTC), 3);
        for (String u : List.of("alice", "bob", "carol", "dave")) chat.register(u);

        // Direct conversation is one per pair
        String ab = chat.direct("alice", "bob");
        check(ab.equals(chat.direct("bob", "alice")), "direct conversation is symmetric");
        expectIllegal(() -> chat.direct("alice", "alice"), "self chat");
        expectIllegal(() -> chat.direct("alice", "nobody"), "unknown user");

        // Live delivery when recipient connected, with DELIVERED receipt
        List<Message> bobInbox = Collections.synchronizedList(new ArrayList<>());
        check(chat.connect("bob", bobInbox::add) == 0, "nothing queued yet");
        Message m1 = chat.send(ab, "alice", "c1", "hi bob");
        check(m1.seq() == 1 && bobInbox.size() == 1 && bobInbox.get(0).equals(m1), "live delivery");
        check(chat.status(ab, 1, "bob") == DeliveryStatus.DELIVERED, "delivered receipt");

        // Idempotent retry: same clientMsgId returns the same message, no second delivery
        check(chat.send(ab, "alice", "c1", "hi bob").equals(m1) && bobInbox.size() == 1, "dedupe on retry");

        // Offline queue: messages wait in order and flush on connect
        chat.disconnect("bob");
        chat.send(ab, "alice", "c2", "are you there?");
        chat.send(ab, "alice", "c3", "ping");
        check(chat.queuedFor("bob") == 2 && chat.status(ab, 2, "bob") == DeliveryStatus.SENT, "queued while offline");
        check(chat.overallStatus(ab, 2) == DeliveryStatus.SENT, "sender sees one tick");
        check(chat.connect("bob", bobInbox::add) == 2, "flushed two");
        check(bobInbox.get(1).seq() == 2 && bobInbox.get(2).seq() == 3, "flushed in order");
        check(chat.status(ab, 3, "bob") == DeliveryStatus.DELIVERED && chat.queuedFor("bob") == 0, "delivered after flush");

        // Read receipts and unread counts
        check(chat.unread("bob", ab) == 3, "three unread");
        chat.markRead("bob", ab, 2);
        check(chat.unread("bob", ab) == 1 && chat.status(ab, 2, "bob") == DeliveryStatus.READ, "read up to 2");
        check(chat.status(ab, 3, "bob") == DeliveryStatus.DELIVERED, "later message still delivered only");
        chat.markRead("bob", ab, 1); // an older cursor never moves backwards
        check(chat.unread("bob", ab) == 1, "read cursor is monotonic");
        check(chat.unread("alice", ab) == 0, "own messages are never unread");

        // Group: sender's status is the minimum across recipients
        String g = chat.group("alice", Set.of("bob", "carol"));
        List<Message> carolInbox = Collections.synchronizedList(new ArrayList<>());
        chat.connect("carol", carolInbox::add);
        chat.disconnect("bob");
        Message gm = chat.send(g, "alice", "g1", "lunch?");
        check(carolInbox.size() == 1 && chat.status(g, gm.seq(), "carol") == DeliveryStatus.DELIVERED, "carol delivered");
        check(chat.overallStatus(g, gm.seq()) == DeliveryStatus.SENT, "bob still pending, overall SENT");
        chat.connect("bob", bobInbox::add);
        check(chat.overallStatus(g, gm.seq()) == DeliveryStatus.DELIVERED, "all delivered");
        chat.markRead("bob", g, 1);
        check(chat.overallStatus(g, gm.seq()) == DeliveryStatus.DELIVERED, "carol has not read yet");
        chat.markRead("carol", g, 1);
        check(chat.overallStatus(g, gm.seq()) == DeliveryStatus.READ, "all read");

        // Membership and validation
        expectIllegal(() -> chat.send(g, "dave", "x", "intruder"), "non member send");
        expectIllegal(() -> chat.history("dave", g, 0, 10), "non member history");
        expectIllegal(() -> chat.send(g, "alice", "y", "  "), "blank message");
        expectIllegal(() -> chat.group("alice", Set.of("bob")), "tiny group");

        // Bounded offline queue drops the oldest but history keeps everything for re-sync
        chat.disconnect("carol");
        String ac = chat.direct("alice", "carol");
        for (int i = 1; i <= 5; i++) chat.send(ac, "alice", "k" + i, "msg " + i);
        check(chat.queuedFor("carol") == 3, "queue bounded at 3");
        carolInbox.clear();
        chat.connect("carol", carolInbox::add);
        check(carolInbox.get(0).seq() == 3, "oldest dropped from queue");
        check(chat.history("carol", ac, 0, 100).size() == 5, "history has all five");
        check(chat.history("carol", ac, 3, 100).get(0).seq() == 4, "history after seq");
        check(chat.history("carol", ac, 0, 2).size() == 2, "history respects limit");

        // Concurrency: many senders into one conversation, order and totals hold
        ChatService busy = new ChatService(Clock.system(ZoneOffset.UTC), 100_000);
        for (String u : List.of("a", "b", "c")) busy.register(u);
        String room = busy.group("a", Set.of("b", "c"));
        List<Message> live = Collections.synchronizedList(new ArrayList<>());
        busy.connect("c", live::add);
        busy.disconnect("c");
        ExecutorService pool = Executors.newFixedThreadPool(8);
        CountDownLatch go = new CountDownLatch(1);
        for (int t = 0; t < 8; t++) {
            String sender = t % 2 == 0 ? "a" : "b";
            int worker = t;
            pool.submit(() -> {
                go.await();
                for (int i = 0; i < 250; i++) busy.send(room, sender, "w" + worker + "-" + i, "m");
                if (worker == 3) busy.connect("c", live::add); // connect races with sends
                return null;
            });
        }
        go.countDown();
        pool.shutdown();
        check(pool.awaitTermination(30, TimeUnit.SECONDS), "workers finished");
        busy.connect("c", live::add);
        check(live.size() == 2000, "c received every message exactly once: " + live.size());
        for (int i = 0; i < live.size(); i++) check(live.get(i).seq() == i + 1, "delivered in sequence order at " + i);

        System.out.println("q05 OK");
    }
}
