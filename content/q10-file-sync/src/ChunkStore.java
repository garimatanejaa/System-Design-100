package archetype.q10;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Content-addressed blob store with reference counts. Identical chunks are stored once however many files and versions
 * use them; a chunk is deleted when the last version referencing it is pruned. Methods are synchronized so retain of a
 * whole version is all-or-nothing and cannot interleave with a release that frees one of its chunks.
 */
final class ChunkStore {
    private final Map<String, byte[]> blobs = new HashMap<>();
    private final Map<String, Integer> refs = new HashMap<>();
    private long bytes;

    synchronized boolean contains(String hash) {
        return blobs.containsKey(hash);
    }

    synchronized void put(String hash, byte[] data) {
        if (!Hashes.sha256(data).equals(hash)) throw new IllegalArgumentException("chunk does not match its hash");
        if (blobs.putIfAbsent(hash, data.clone()) == null) bytes += data.length;
    }

    synchronized byte[] get(String hash) {
        byte[] b = blobs.get(hash);
        if (b == null) throw new IllegalStateException("missing chunk " + hash);
        return b.clone();
    }

    /** Adds one reference per listed hash (duplicates count separately); fails without side effects if any chunk is absent. */
    synchronized void retain(List<String> hashes) {
        for (String h : hashes) if (!blobs.containsKey(h)) throw new IllegalStateException("missing chunk " + h);
        for (String h : hashes) refs.merge(h, 1, Integer::sum);
    }

    synchronized void release(List<String> hashes) {
        for (String h : hashes) {
            int left = refs.merge(h, -1, Integer::sum);
            if (left <= 0) {
                refs.remove(h);
                byte[] gone = blobs.remove(h);
                if (gone != null) bytes -= gone.length;
            }
        }
    }

    synchronized int refCount(String hash) {
        return refs.getOrDefault(hash, 0);
    }

    synchronized long storedBytes() {
        return bytes;
    }

    synchronized int chunkCount() {
        return blobs.size();
    }
}
