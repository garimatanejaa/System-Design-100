package archetype.q05;

import java.time.Instant;

/** Immutable chat message. seq is the server-assigned, gap-free order within its conversation. */
public record Message(String conversationId, long seq, String sender, String text, Instant sentAt) {}
