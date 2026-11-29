package archetype.q05;

import java.time.Clock;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Consumer;

/**
 * Chat core: users, direct and group conversations, ordered idempotent send, live delivery or offline queueing,
 * delivery and read receipts, unread counts and history sync.
 * Thread-safe. Lock order is always conversation, then mailbox, and receipt updates are lock-free, so there is no
 * cycle: send holds the conversation lock while offering to mailboxes (which keeps per-conversation delivery order
 * identical to sequence order), while connect only takes the mailbox lock.
 */
public final class ChatService {
    private final Clock clock;
    private final int offlineLimit;
    private final Map<String, Mailbox> users = new ConcurrentHashMap<>();
    private final Map<String, Conversation> conversations = new ConcurrentHashMap<>();
    private final AtomicInteger conversationCounter = new AtomicInteger();

    public ChatService(Clock clock, int offlineLimit) {
        this.clock = clock;
        this.offlineLimit = offlineLimit;
    }

    public void register(String userId) {
        if (userId == null || userId.isBlank()) throw new IllegalArgumentException("user id required");
        users.computeIfAbsent(userId, u -> new Mailbox(u, offlineLimit, this::recordDelivered));
    }

    /** One direct conversation per pair, regardless of argument order. */
    public String direct(String a, String b) {
        requireUser(a);
        requireUser(b);
        if (a.equals(b)) throw new IllegalArgumentException("cannot chat with yourself");
        String id = "d:" + new TreeSet<>(List.of(a, b)).stream().reduce((x, y) -> x + "+" + y).orElseThrow();
        conversations.computeIfAbsent(id, k -> new Conversation(k, Set.of(a, b)));
        return id;
    }

    public String group(String creator, Set<String> members) {
        requireUser(creator);
        Set<String> all = new TreeSet<>(members);
        all.add(creator);
        if (all.size() < 3) throw new IllegalArgumentException("a group needs at least three members");
        all.forEach(this::requireUser);
        String id = "g:" + conversationCounter.incrementAndGet();
        conversations.put(id, new Conversation(id, all));
        return id;
    }

    /** Idempotent on (sender, clientMsgId): a retried send after a lost ack returns the original message. */
    public Message send(String conversationId, String sender, String clientMsgId, String text) {
        Conversation c = conversation(conversationId);
        if (!c.members.contains(sender)) throw new IllegalArgumentException(sender + " is not a member");
        if (text == null || text.isBlank()) throw new IllegalArgumentException("empty message");
        synchronized (c) {
            long before = c.lastSeq();
            Message m = c.append(sender, clientMsgId, text, clock);
            if (m.seq() <= before) return m; // duplicate: already fanned out
            for (String member : c.members) if (!member.equals(sender)) users.get(member).offer(m);
            return m;
        }
    }

    /** Attaches a device; returns how many queued messages were flushed to it. */
    public int connect(String userId, Consumer<Message> sink) {
        requireUser(userId);
        return users.get(userId).attach(sink);
    }

    public void disconnect(String userId) {
        requireUser(userId);
        users.get(userId).detach();
    }

    public void markRead(String userId, String conversationId, long upToSeq) {
        Conversation c = memberConversation(userId, conversationId);
        c.markRead(userId, upToSeq);
    }

    public long unread(String userId, String conversationId) {
        return memberConversation(userId, conversationId).unread(userId);
    }

    public DeliveryStatus status(String conversationId, long seq, String recipient) {
        return conversation(conversationId).status(seq, recipient);
    }

    public DeliveryStatus overallStatus(String conversationId, long seq) {
        return conversation(conversationId).overall(seq);
    }

    /** Messages after the client's last known sequence number: how a device re-syncs after a gap. */
    public List<Message> history(String userId, String conversationId, long afterSeq, int limit) {
        return new ArrayList<>(memberConversation(userId, conversationId).after(afterSeq, limit));
    }

    public int queuedFor(String userId) {
        requireUser(userId);
        return users.get(userId).queued();
    }

    private void recordDelivered(Message m, String recipient) {
        conversation(m.conversationId()).advance(m.seq(), recipient, DeliveryStatus.DELIVERED);
    }

    private Conversation memberConversation(String userId, String conversationId) {
        Conversation c = conversation(conversationId);
        if (!c.members.contains(userId)) throw new IllegalArgumentException(userId + " is not a member");
        return c;
    }

    private Conversation conversation(String id) {
        Conversation c = conversations.get(id);
        if (c == null) throw new IllegalArgumentException("unknown conversation " + id);
        return c;
    }

    private void requireUser(String id) {
        if (id == null || !users.containsKey(id)) throw new IllegalArgumentException("unknown user " + id);
    }
}
