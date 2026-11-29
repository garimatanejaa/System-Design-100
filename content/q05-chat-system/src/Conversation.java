package archetype.q05;

import java.time.Clock;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * One direct or group conversation. Appends are serialized by the conversation lock, which is what gives every
 * message a unique, gap-free sequence number and a single total order that all members see.
 * Receipts live in concurrent maps updated with monotonic merges, so recording a receipt never needs the lock.
 */
final class Conversation {
    final String id;
    final Set<String> members;
    private final List<Message> messages = new ArrayList<>();
    private final Map<String, Message> byClientId = new HashMap<>();
    private final Map<Long, Map<String, DeliveryStatus>> receipts = new ConcurrentHashMap<>();
    private final Map<String, Long> readCursor = new ConcurrentHashMap<>();

    Conversation(String id, Set<String> members) {
        this.id = id;
        this.members = Set.copyOf(members);
    }

    /** Appends once per (sender, clientMsgId); a retry returns the original message. */
    synchronized Message append(String sender, String clientMsgId, String text, Clock clock) {
        String dedupeKey = sender + "|" + clientMsgId;
        Message existing = byClientId.get(dedupeKey);
        if (existing != null) return existing;
        Message m = new Message(id, messages.size() + 1L, sender, text, clock.instant());
        messages.add(m);
        byClientId.put(dedupeKey, m);
        Map<String, DeliveryStatus> perRecipient = new ConcurrentHashMap<>();
        for (String member : members) if (!member.equals(sender)) perRecipient.put(member, DeliveryStatus.SENT);
        receipts.put(m.seq(), perRecipient);
        return m;
    }

    void advance(long seq, String recipient, DeliveryStatus status) {
        Map<String, DeliveryStatus> perRecipient = receipts.get(seq);
        if (perRecipient != null && perRecipient.containsKey(recipient)) {
            perRecipient.merge(recipient, status, (old, next) -> next.compareTo(old) > 0 ? next : old);
        }
    }

    void markRead(String user, long upToSeq) {
        long capped = Math.min(upToSeq, lastSeq());
        readCursor.merge(user, capped, Math::max);
        for (long s = 1; s <= capped; s++) advance(s, user, DeliveryStatus.READ);
    }

    DeliveryStatus status(long seq, String recipient) {
        Map<String, DeliveryStatus> perRecipient = receipts.get(seq);
        if (perRecipient == null || !perRecipient.containsKey(recipient)) throw new IllegalArgumentException("no such receipt");
        return perRecipient.get(recipient);
    }

    /** Sender-facing status: the least advanced recipient decides (like WhatsApp's double ticks in a group). */
    DeliveryStatus overall(long seq) {
        Map<String, DeliveryStatus> perRecipient = receipts.get(seq);
        if (perRecipient == null) throw new IllegalArgumentException("no such message");
        return perRecipient.values().stream().min(DeliveryStatus::compareTo).orElse(DeliveryStatus.READ);
    }

    synchronized long lastSeq() {
        return messages.size();
    }

    synchronized long unread(String user) {
        long cursor = readCursor.getOrDefault(user, 0L);
        return messages.stream().filter(m -> m.seq() > cursor && !m.sender().equals(user)).count();
    }

    synchronized List<Message> after(long afterSeq, int limit) {
        int from = (int) Math.max(0, Math.min(afterSeq, messages.size()));
        return List.copyOf(messages.subList(from, Math.min(messages.size(), from + Math.max(0, limit))));
    }
}
