package archetype.q01;

/** Base62 codec for non-negative longs. Alphabet order is part of the contract (stored codes depend on it). */
public final class Base62 {
    private static final String ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
    private static final int BASE = ALPHABET.length();

    private Base62() {}

    public static String encode(long value) {
        if (value < 0) throw new IllegalArgumentException("negative value: " + value);
        if (value == 0) return "0";
        StringBuilder sb = new StringBuilder();
        while (value > 0) {
            sb.append(ALPHABET.charAt((int) (value % BASE)));
            value /= BASE;
        }
        return sb.reverse().toString();
    }

    public static long decode(String code) {
        if (code == null || code.isEmpty()) throw new IllegalArgumentException("empty code");
        long result = 0;
        for (int i = 0; i < code.length(); i++) {
            int digit = ALPHABET.indexOf(code.charAt(i));
            if (digit < 0) throw new IllegalArgumentException("not base62: " + code);
            result = Math.addExact(Math.multiplyExact(result, BASE), digit);
        }
        return result;
    }

    public static boolean isValid(String code) {
        if (code == null || code.isEmpty()) return false;
        for (int i = 0; i < code.length(); i++) if (ALPHABET.indexOf(code.charAt(i)) < 0) return false;
        return true;
    }
}
