package archetype.q10;

import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;

/**
 * One device's folder and sync loop. {@link #sync()} first pushes dirty files (chunk, ask the server which hashes it
 * lacks, upload only those, commit against the version this device last saw) and then pulls what changed on the
 * server since its cursor, downloading only chunks missing from its local chunk cache. If a push loses a version race
 * the local bytes are kept as a "conflicted copy" file and the server version wins the original name, so no edit is
 * ever silently lost. A device is single-threaded by contract (one sync loop); the server it talks to is thread-safe.
 */
public final class DeviceClient {
    public final String device;
    private final SyncServer server;
    private final Chunker chunker;
    private final Map<String, byte[]> files = new TreeMap<>();
    private final Map<String, Integer> baseVersion = new HashMap<>();
    private final Set<String> dirty = new HashSet<>();
    private final Map<String, byte[]> chunkCache = new HashMap<>();
    private int cursor;
    private long bytesUploaded;
    private long bytesDownloaded;

    DeviceClient(String device, SyncServer server, Chunker chunker) {
        this.device = device;
        this.server = server;
        this.chunker = chunker;
    }

    public void write(String path, byte[] data) {
        files.put(path, data.clone());
        dirty.add(path);
    }

    public void remove(String path) {
        if (files.remove(path) != null) dirty.add(path);
    }

    public byte[] read(String path) {
        byte[] b = files.get(path);
        return b == null ? null : b.clone();
    }

    public Set<String> paths() {
        return new TreeSet<>(files.keySet());
    }

    public long bytesUploaded() { return bytesUploaded; }
    public long bytesDownloaded() { return bytesDownloaded; }

    public void sync() {
        push();
        pull();
    }

    private void push() {
        while (!dirty.isEmpty()) {
            List<String> batch = new ArrayList<>(dirty);
            dirty.clear();
            for (String path : batch) {
                try {
                    commitLocal(path);
                } catch (VersionConflictException lost) {
                    keepConflictedCopy(path);
                }
            }
        }
    }

    private void commitLocal(String path) {
        int base = baseVersion.getOrDefault(path, 0);
        byte[] data = files.get(path);
        if (data == null) {
            if (base > 0) baseVersion.put(path, server.delete(path, base, device));
            return;
        }
        List<byte[]> chunks = chunker.split(data);
        List<String> hashes = new ArrayList<>();
        Map<String, byte[]> byHash = new HashMap<>();
        for (byte[] c : chunks) {
            String h = Hashes.sha256(c);
            hashes.add(h);
            byHash.put(h, c);
        }
        for (String h : server.missing(hashes)) {
            server.uploadChunk(h, byHash.get(h));
            bytesUploaded += byHash.get(h).length;
        }
        baseVersion.put(path, server.commit(path, base, hashes, data.length, device));
        chunkCache.putAll(byHash);
    }

    private void keepConflictedCopy(String path) {
        byte[] mine = files.remove(path);
        if (mine != null) {
            files.put(path + " (conflicted copy " + device + ")", mine);
            dirty.add(path + " (conflicted copy " + device + ")");
        }
    }

    private void pull() {
        SyncServer.Changes changes = server.changesSince(cursor);
        for (String path : changes.paths()) {
            FileVersion latest = server.latest(path);
            if (latest.number() == baseVersion.getOrDefault(path, 0)) continue;
            if (latest.deleted()) {
                files.remove(path);
            } else {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                for (String h : latest.chunks()) out.writeBytes(fetch(h));
                files.put(path, out.toByteArray());
            }
            baseVersion.put(path, latest.number());
        }
        cursor = changes.cursor();
    }

    private byte[] fetch(String hash) {
        byte[] cached = chunkCache.get(hash);
        if (cached != null) return cached;
        byte[] data = server.readChunk(hash);
        bytesDownloaded += data.length;
        chunkCache.put(hash, data);
        return data;
    }
}
