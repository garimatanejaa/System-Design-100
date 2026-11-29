package archetype.q04;

/** Thrown when a requested seat is already held or booked. */
public class SeatUnavailableException extends RuntimeException {
    public SeatUnavailableException(String seatId) {
        super("seat unavailable: " + seatId);
    }
}
