package archetype.q04;

/** Charges and refunds a user. charge returns false when the payment is declined. */
public interface PaymentGateway {
    boolean charge(String userId, long cents);

    void refund(String userId, long cents);
}
