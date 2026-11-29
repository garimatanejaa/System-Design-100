package archetype.q02;

import java.time.Duration;

/** Result of a limiter check. retryAfter is zero when allowed. */
public record Decision(boolean allowed, long remaining, Duration retryAfter) {
    public static Decision allow(long remaining) {
        return new Decision(true, remaining, Duration.ZERO);
    }

    public static Decision deny(Duration retryAfter) {
        return new Decision(false, 0, retryAfter);
    }
}
