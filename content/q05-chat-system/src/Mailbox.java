package archetype.q05;

import java.util.ArrayDeque;
import java.util.function.BiConsumer;
import java.util.function.Consumer;

/**
 * Per-user inbox. While the user is offline messages wait in a bounded FIFO queue; when a device connects the queue
 * is drained in order before any new message is delivered live. attach, detach and offer share one lock, so a message
 * is delivered exactly once: either straight to the live sink or through the queue, never both and never neither.
 * Sinks must not block (hand off to a socket write buffer) because they run while the lock is held.
 * Overflowing drops the oldest queued message: it remains in conversation history, and the client re-syncs from it.
 */
final class Mailbox {
    private final String user;
    private final int limit;
    private final BiConsumer<Message, String> onDelivered;
    private final ArrayDeque<Message> queue = new ArrayDeque<>();
    private Consumer<Message> sink;

    Mailbox(String user, int limit, BiConsumer<Message, String> onDelivered) {
        this.user = user;
        this.limit = limit;
        this.onDelivered = onDelivered;
    }

    synchronized void offer(Message m) {
        if (sink != null) {
            sink.accept(m);
            onDelivered.accept(m, user);
            return;
        }
        if (queue.size() == limit) queue.pollFirst();
        queue.addLast(m);
    }

    synchronized int attach(Consumer<Message> newSink) {
        sink = newSink;
        int drained = 0;
        while (!queue.isEmpty()) {
            Message m = queue.pollFirst();
            sink.accept(m);
            onDelivered.accept(m, user);
            drained++;
        }
        return drained;
    }

    synchronized void detach() {
        sink = null;
    }

    synchronized int queued() {
        return queue.size();
    }
}
