package archetype.q04;

/** Charges a user. Returns false when the payment is declined. */
public interface PaymentGateway {
    boolean charge(String userId, long cents);
}
