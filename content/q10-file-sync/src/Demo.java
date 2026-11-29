package archetype.q10;

import java.io.ByteArrayOutputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Random;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

public class Demo {
    private static void check(boolean cond, String msg) {
        if (!cond) throw new AssertionError(msg);
    }

    private static byte[] random(int n, long seed) {
        byte[] b = new byte[n];
        new Random(seed).nextBytes(b);
        return b;
    }

    private static Set<String> hashes(Chunker chunker, byte[] data) {
        Set<String> out = new HashSet<>();
        for (byte[] c : chunker.split(data)) out.add(Hashes.sha256(c));
        return out;
    }

    private static List<String> hashList(Chunker chunker, byte[] data) {
        List<String> out = new ArrayList<>();
        for (byte[] c : chunker.split(data)) out.add(Hashes.sha256(c));
        return out;
    }

    public static void main(String[] args) throws Exception {
        Chunker chunker = new Chunker(64, 7, 1024);

        // Chunking: lossless, bounded sizes, deterministic, empty file has no chunks
        byte[] big = random(20_000, 1);
        List<byte[]> chunks = chunker.split(big);
        ByteArrayOutputStream joined = new ByteArrayOutputStream();
        for (byte[] c : chunks) joined.writeBytes(c);
        check(Arrays.equals(joined.toByteArray(), big), "chunks reassemble to the original");
        for (int i = 0; i < chunks.size() - 1; i++) check(chunks.get(i).length >= 64 && chunks.get(i).length <= 1024, "size bounds");
        check(chunks.size() > 40, "content-defined cuts produce many chunks: " + chunks.size());
        check(hashList(chunker, big).equals(hashList(chunker, big.clone())), "deterministic");
        check(chunker.split(new byte[0]).isEmpty(), "empty file");

        // Content-defined boundaries survive an insert at the front: most chunks keep their hash
        byte[] shifted = new byte[big.length + 10];
        System.arraycopy(random(10, 2), 0, shifted, 0, 10);
        System.arraycopy(big, 0, shifted, 10, big.length);
        Set<String> before = hashes(chunker, big);
        Set<String> after = hashes(chunker, shifted);
        Set<String> common = new HashSet<>(before);
        common.retainAll(after);
        check(common.size() >= before.size() * 0.9, "front insert keeps >= 90% of chunks: " + common.size() + "/" + before.size());

        // Server integrity: wrong hash rejected, commit with a missing chunk rejected with no side effects
        SyncServer server = new SyncServer();
        try {
            server.uploadChunk("deadbeef", new byte[] {1, 2, 3});
            throw new AssertionError("hash mismatch must be rejected");
        } catch (IllegalArgumentException expected) {
            // expected
        }
        try {
            server.commit("ghost.txt", 0, List.of(Hashes.sha256(new byte[] {9})), 1, "d");
            throw new AssertionError("commit with missing chunk must fail");
        } catch (IllegalStateException expected) {
            // expected
        }
        check(server.latest("ghost.txt") == null && server.changesSince(0).paths().isEmpty(), "failed commit left no trace");

        // Two devices sync a new file; second pulls it whole
        DeviceClient laptop = new DeviceClient("laptop", server, chunker);
        DeviceClient phone = new DeviceClient("phone", server, chunker);
        laptop.write("docs/report.bin", big);
        laptop.sync();
        phone.sync();
        check(Arrays.equals(phone.read("docs/report.bin"), big), "phone received the file");
        check(laptop.bytesUploaded() == big.length && phone.bytesDownloaded() == big.length, "first sync moves every byte once");

        // Dedup: identical content under another name uploads nothing and stores nothing new
        long storedBefore = server.storedBytes();
        long uploadedBefore = laptop.bytesUploaded();
        laptop.write("docs/report-copy.bin", big);
        laptop.sync();
        check(laptop.bytesUploaded() == uploadedBefore && server.storedBytes() == storedBefore, "duplicate content is deduplicated");
        check(server.chunkRefs(hashList(chunker, big).get(0)) == 2, "shared chunk has two references");

        // Delta sync: a one byte edit uploads and downloads only the affected chunk
        byte[] edited = big.clone();
        edited[10_000] ^= 0x7f;
        long up = laptop.bytesUploaded();
        long down = phone.bytesDownloaded();
        laptop.write("docs/report.bin", edited);
        laptop.sync();
        phone.sync();
        check(Arrays.equals(phone.read("docs/report.bin"), edited), "edit propagated");
        check(laptop.bytesUploaded() - up < 2_048, "delta upload: " + (laptop.bytesUploaded() - up));
        check(phone.bytesDownloaded() - down < 2_048, "delta download: " + (phone.bytesDownloaded() - down));
        List<FileVersion> history = server.history("docs/report.bin");
        check(history.size() == 2 && history.get(1).number() == 2, "edit made version 2");

        // Delete propagates as a tombstone
        phone.remove("docs/report-copy.bin");
        phone.sync();
        laptop.sync();
        check(laptop.read("docs/report-copy.bin") == null && laptop.paths().equals(Set.of("docs/report.bin")), "delete synced");

        // Conflict: both edit the same base; loser's bytes survive as a conflicted copy and devices converge
        laptop.write("notes.txt", "base".getBytes());
        laptop.sync();
        phone.sync();
        laptop.write("notes.txt", "laptop edit".getBytes());
        phone.write("notes.txt", "phone edit".getBytes());
        laptop.sync();
        phone.sync();
        laptop.sync();
        check(new String(laptop.read("notes.txt")).equals("laptop edit"), "first committer wins the name");
        check(new String(phone.read("notes.txt")).equals("laptop edit"), "loser adopts the server version");
        check(new String(phone.read("notes.txt (conflicted copy phone)")).equals("phone edit"), "loser's edit kept as a copy");
        check(laptop.paths().equals(phone.paths()), "both devices hold the same files");

        // Versioning and pruning on a fresh server
        SyncServer vs = new SyncServer();
        DeviceClient dev = new DeviceClient("dev", vs, chunker);
        byte[] v1 = random(5_000, 11);
        byte[] v2 = random(5_000, 12);
        byte[] v3 = random(5_000, 13);
        for (byte[] content : List.of(v1, v2, v3)) {
            dev.write("f", content);
            dev.sync();
        }
        check(vs.history("f").size() == 3, "three versions");
        check(vs.restore("f", 1, "dev") == 4, "restore creates a new version");
        dev.sync();
        check(Arrays.equals(dev.read("f"), v1), "restored content is version 1");
        vs.prune("f", 1);
        check(vs.history("f").size() == 1 && vs.storedChunks() == hashes(chunker, v1).size(), "prune frees chunks only old versions used");
        try {
            vs.restore("f", 2, "dev");
            throw new AssertionError("pruned version cannot be restored");
        } catch (IllegalStateException expected) {
            // expected
        }
        try {
            vs.prune("f", 0);
            throw new AssertionError("must keep latest");
        } catch (IllegalArgumentException expected) {
            // expected
        }

        // Concurrency 1: 16 devices race to create the same file at version 0; exactly one wins
        SyncServer race = new SyncServer();
        ExecutorService pool = Executors.newFixedThreadPool(16);
        CountDownLatch go = new CountDownLatch(1);
        AtomicInteger wins = new AtomicInteger();
        AtomicInteger conflicts = new AtomicInteger();
        List<Future<?>> futures = new ArrayList<>();
        List<List<String>> mine = new ArrayList<>();
        for (int i = 0; i < 16; i++) {
            final byte[] data = random(3_000, 100 + i);
            final List<String> hs = hashList(chunker, data);
            mine.add(hs);
            final String name = "dev" + i;
            futures.add(pool.submit(() -> {
                go.await();
                for (byte[] c : chunker.split(data)) race.uploadChunk(Hashes.sha256(c), c);
                try {
                    race.commit("shared", 0, hs, data.length, name);
                    wins.incrementAndGet();
                } catch (VersionConflictException e) {
                    conflicts.incrementAndGet();
                }
                return null;
            }));
        }
        go.countDown();
        for (Future<?> f : futures) f.get(30, TimeUnit.SECONDS);
        check(wins.get() == 1 && conflicts.get() == 15 && race.history("shared").size() == 1, "one commit wins");
        FileVersion winner = race.latest("shared");
        int referenced = 0;
        for (List<String> hs : mine) {
            boolean isWinner = hs.equals(winner.chunks());
            for (String h : hs) check(race.chunkRefs(h) == (isWinner ? 1 : 0), "only the winner's chunks are referenced");
            if (isWinner) referenced++;
        }
        check(referenced == 1, "exactly one winner's chunk list");

        // Concurrency 2: six devices sync in parallel, all touching one shared name, then converge
        SyncServer hub = new SyncServer();
        List<DeviceClient> devices = new ArrayList<>();
        for (int i = 0; i < 6; i++) devices.add(new DeviceClient("d" + i, hub, chunker));
        CountDownLatch go2 = new CountDownLatch(1);
        List<Future<?>> syncs = new ArrayList<>();
        for (int i = 0; i < devices.size(); i++) {
            final DeviceClient d = devices.get(i);
            final int n = i;
            syncs.add(pool.submit(() -> {
                go2.await();
                d.write("own-" + n + ".bin", random(4_000, 500 + n));
                d.write("shared.bin", random(4_000, 900 + n));
                d.sync();
                return null;
            }));
        }
        go2.countDown();
        for (Future<?> f : syncs) f.get(30, TimeUnit.SECONDS);
        pool.shutdown();
        for (int round = 0; round < 3; round++) for (DeviceClient d : devices) d.sync();
        Set<String> expectedPaths = devices.get(0).paths();
        check(expectedPaths.size() == 6 + 1 + 5, "6 own files, one shared winner, 5 conflicted copies: " + expectedPaths.size());
        for (DeviceClient d : devices) {
            check(d.paths().equals(expectedPaths), d.device + " has the same file set");
            for (String p : expectedPaths) check(Arrays.equals(d.read(p), devices.get(0).read(p)), d.device + " has identical bytes for " + p);
        }

        System.out.println("OK");
    }
}
