package archetype.q07;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ConcurrentLinkedQueue;

/**
 * Editor replica. Local edits apply immediately (zero-latency typing) and queue in {@code outgoing}; only the head is
 * in flight, so the server never sees a base revision the client cannot account for. A remote op is transformed
 * past every outgoing op before it touches the local text, and each outgoing op is transformed past it in turn.
 * Receiving is decoupled from the network by an inbox that {@link #pump()} drains, which lets tests delay delivery.
 * Thread-safe: all state is guarded by this object's monitor.
 */
public final class DocClient {
    private final String site;
    private final DocServer server;
    private final ConcurrentLinkedQueue<DocServer.Broadcast> inbox = new ConcurrentLinkedQueue<>();
    private final StringBuilder text = new StringBuilder();
    private final List<Op> outgoing = new ArrayList<>();
    private int revision;

    public DocClient(String site, DocServer server) {
        this.site = site;
        this.server = server;
        DocServer.Snapshot s = server.join(inbox);
        text.append(s.text());
        revision = s.revision();
    }

    public synchronized void insert(int pos, char ch) {
        enqueue(Op.insert(pos, ch, site));
    }

    public synchronized void delete(int pos) {
        enqueue(Op.delete(pos, site));
    }

    private void enqueue(Op op) {
        op.apply(text);
        outgoing.add(op);
        if (outgoing.size() == 1) server.submit(revision, op);
    }

    /** Processes every delivered broadcast; returns how many were handled. */
    public synchronized int pump() {
        int handled = 0;
        DocServer.Broadcast b;
        while ((b = inbox.poll()) != null) {
            receive(b);
            handled++;
        }
        return handled;
    }

    private void receive(DocServer.Broadcast b) {
        revision = b.revision();
        if (b.op().site().equals(site)) {
            // One op per site is in flight and the server preserves order, so an own broadcast acks the head.
            outgoing.remove(0);
            if (!outgoing.isEmpty()) server.submit(revision, outgoing.get(0));
            return;
        }
        Op remote = b.op();
        for (int i = 0; i < outgoing.size(); i++) {
            Op local = outgoing.get(i);
            outgoing.set(i, Transformer.transform(local, remote));
            remote = Transformer.transform(remote, local);
        }
        remote.apply(text);
    }

    public synchronized String text() {
        return text.toString();
    }

    public synchronized boolean idle() {
        return outgoing.isEmpty() && inbox.isEmpty();
    }
}
