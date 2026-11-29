package archetype.q07;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ConcurrentLinkedQueue;

/**
 * Authoritative document. Every submitted op carries the revision the client had seen; the server transforms it
 * against everything committed since, applies it, appends it to history and broadcasts the transformed op to all
 * clients (the originator receives it as its acknowledgement). Thread-safe: submit and join are synchronized, which
 * is what gives the single total order; broadcasts only touch lock-free queues so no lock cycle with clients exists.
 */
public final class DocServer {
    public record Broadcast(int revision, Op op) {}
    public record Snapshot(String text, int revision) {}

    private final StringBuilder text = new StringBuilder();
    private final List<Op> history = new ArrayList<>();
    private final List<ConcurrentLinkedQueue<Broadcast>> inboxes = new ArrayList<>();

    public synchronized Snapshot join(ConcurrentLinkedQueue<Broadcast> inbox) {
        inboxes.add(inbox);
        return new Snapshot(text.toString(), history.size());
    }

    public synchronized void submit(int baseRevision, Op op) {
        if (baseRevision < 0 || baseRevision > history.size()) throw new IllegalArgumentException("bad revision");
        Op rebased = op;
        for (Op committed : history.subList(baseRevision, history.size())) {
            rebased = Transformer.transform(rebased, committed);
        }
        rebased.apply(text);
        history.add(rebased);
        Broadcast b = new Broadcast(history.size(), rebased);
        for (ConcurrentLinkedQueue<Broadcast> inbox : inboxes) inbox.add(b);
    }

    public synchronized String text() {
        return text.toString();
    }

    public synchronized int revision() {
        return history.size();
    }
}
