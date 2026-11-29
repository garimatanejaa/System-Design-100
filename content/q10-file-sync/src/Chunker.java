package archetype.q10;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.SplittableRandom;

/**
 * Content-defined chunking with a gear rolling hash. A cut is made where the hash of the last 64 bytes has its low
 * bits clear, so boundaries follow the content: inserting bytes near the start moves only nearby boundaries and every
 * later chunk keeps the same bytes, hence the same hash, and dedups. Fixed-size chunks would all shift and change.
 * Chunks are at least {@code minSize} (not smaller than the 64 byte hash window) and at most {@code maxSize}.
 */
final class Chunker {
    private static final long[] GEAR = new long[256];

    static {
        SplittableRandom rnd = new SplittableRandom(0x5EEDL);
        for (int i = 0; i < GEAR.length; i++) GEAR[i] = rnd.nextLong();
    }

    private final int minSize;
    private final int maxSize;
    private final long mask;

    Chunker(int minSize, int maskBits, int maxSize) {
        if (minSize < 64 || maxSize < minSize) throw new IllegalArgumentException("need 64 <= min <= max");
        this.minSize = minSize;
        this.maxSize = maxSize;
        this.mask = (1L << maskBits) - 1;
    }

    List<byte[]> split(byte[] data) {
        List<byte[]> chunks = new ArrayList<>();
        int start = 0;
        long hash = 0;
        for (int i = 0; i < data.length; i++) {
            hash = (hash << 1) + GEAR[data[i] & 0xff];
            int len = i - start + 1;
            if (len >= maxSize || (len >= minSize && (hash & mask) == 0)) {
                chunks.add(Arrays.copyOfRange(data, start, i + 1));
                start = i + 1;
                hash = 0;
            }
        }
        if (start < data.length) chunks.add(Arrays.copyOfRange(data, start, data.length));
        return chunks;
    }
}
