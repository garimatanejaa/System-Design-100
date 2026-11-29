package archetype.q05;

/** Per-recipient message state. Order matters: a status only ever moves forward. */
public enum DeliveryStatus {
    SENT,       // stored on the server, recipient not reached yet
    DELIVERED,  // handed to the recipient's connected device
    READ        // recipient opened the conversation past this message
}
