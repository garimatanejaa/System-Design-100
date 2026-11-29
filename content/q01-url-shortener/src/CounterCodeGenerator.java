package archetype.q01;

import java.util.concurrent.atomic.AtomicLong;

/**
 * Counter + base62 generator. In production each app server leases a block of ids
 * from a coordinator (ZooKeeper/DB row) so the hot path never leaves the process;
 * here the block lease is modelled by {@link BlockLease}. Codes are scrambled with a
 * multiplicative permutation so consecutive ids do not give consecutive codes.
 * Thread-safe: the in-block cursor is an AtomicLong and lease refills are synchronized.
 */
public final class CounterCodeGenerator implements CodeGenerator {
    /** Hands out disjoint id blocks, the way a central allocator would. */
    public static final class BlockLease {
        private final AtomicLong nextBlockStart = new AtomicLong(1);
        private final long blockSize;

        public BlockLease(long blockSize) {
            if (blockSize <= 0) throw new IllegalArgumentException("blockSize must be positive");
            this.blockSize = blockSize;
        }

        long lease() {
            return nextBlockStart.getAndAdd(blockSize);
        }
    }

    // Odd multiplier is invertible modulo 2^k, so the mapping is a bijection: no collisions introduced.
    private static final long MULTIPLIER = 0x9E3779B97F4A7C15L;
    private static final long MASK = (1L << 41) - 1; // keeps codes within 7 base62 characters (62^7 > 2^41)

    private final BlockLease lease;
    private final long blockSize;
    private long cursor;
    private long blockEnd;

    public CounterCodeGenerator(BlockLease lease, long blockSize) {
        this.lease = lease;
        this.blockSize = blockSize;
    }

    @Override
    public synchronized String next() {
        if (cursor == blockEnd) {
            cursor = lease.lease();
            blockEnd = cursor + blockSize;
        }
        long id = cursor++;
        return Base62.encode((id * MULTIPLIER) & MASK);
    }
}
