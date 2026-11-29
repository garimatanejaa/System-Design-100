package archetype.q10;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Metadata service plus chunk store. Clients upload only the chunks the server lacks, then commit a version with
 * optimistic concurrency: the commit names the version it was based on and is rejected if the file moved on. The
 * change log gives each client a cursor to ask what changed. Thread-safe: metadata methods are synchronized (the
 * critical sections only touch hashes, never file bytes); the chunk store has its own lock.
 */
public final class SyncServer {
    public record Changes(int cursor, Set<String> paths) {}

    private final ChunkStore store = new ChunkStore();
    private final Map<String, List<FileVersion>> files = new HashMap<>();
    private final List<String> changeLog = new ArrayList<>();

    /** The subset of {@code hashes} not yet stored, in order, deduplicated. */
    public synchronized List<String> missing(List<String> hashes) {
        Set<String> need = new LinkedHashSet<>();
        for (String h : hashes) if (!store.contains(h)) need.add(h);
        return new ArrayList<>(need);
    }

    public void uploadChunk(String hash, byte[] data) {
        store.put(hash, data);
    }

    public byte[] readChunk(String hash) {
        return store.get(hash);
    }

    public synchronized int commit(String path, int expectedVersion, List<String> chunks, long size, String device) {
        return append(path, expectedVersion, new FileVersion(0, chunks, size, false, device));
    }

    public synchronized int delete(String path, int expectedVersion, String device) {
        return append(path, expectedVersion, new FileVersion(0, List.of(), 0, true, device));
    }

    /** Creates a new version whose content is an older one: history is never rewritten. */
    public synchronized int restore(String path, int version, String device) {
        FileVersion old = history(path).stream().filter(v -> v.number() == version).findFirst()
                .orElseThrow(() -> new IllegalStateException("version " + version + " no longer exists"));
        return append(path, latestNumber(path), new FileVersion(0, old.chunks(), old.size(), old.deleted(), device));
    }

    /** Drops all but the newest {@code keep} versions and frees chunks nothing else references. */
    public synchronized void prune(String path, int keep) {
        if (keep < 1) throw new IllegalArgumentException("must keep at least the latest version");
        List<FileVersion> versions = files.getOrDefault(path, new ArrayList<>());
        while (versions.size() > keep) store.release(versions.remove(0).chunks());
    }

    public synchronized FileVersion latest(String path) {
        List<FileVersion> versions = files.get(path);
        return versions == null || versions.isEmpty() ? null : versions.get(versions.size() - 1);
    }

    public synchronized List<FileVersion> history(String path) {
        return new ArrayList<>(files.getOrDefault(path, List.of()));
    }

    public synchronized Changes changesSince(int cursor) {
        return new Changes(changeLog.size(), new LinkedHashSet<>(changeLog.subList(cursor, changeLog.size())));
    }

    public int chunkRefs(String hash) {
        return store.refCount(hash);
    }

    public long storedBytes() {
        return store.storedBytes();
    }

    public int storedChunks() {
        return store.chunkCount();
    }

    private int latestNumber(String path) {
        FileVersion v = latest(path);
        return v == null ? 0 : v.number();
    }

    private int append(String path, int expectedVersion, FileVersion draft) {
        int current = latestNumber(path);
        if (expectedVersion != current) throw new VersionConflictException(path, current);
        store.retain(draft.chunks());
        FileVersion v = new FileVersion(current + 1, draft.chunks(), draft.size(), draft.deleted(), draft.device());
        files.computeIfAbsent(path, k -> new ArrayList<>()).add(v);
        changeLog.add(path);
        return v.number();
    }
}
