package archetype.q09;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

public class Demo {
    private static void check(boolean cond, String msg) {
        if (!cond) throw new AssertionError(msg);
    }

    private static void expectIllegal(Runnable r, String msg) {
        try {
            r.run();
        } catch (IllegalArgumentException expected) {
            return;
        }
        throw new AssertionError(msg);
    }

    public static void main(String[] args) throws Exception {
        Rendition p240 = new Rendition("240p", 400, 240);
        Rendition p480 = new Rendition("480p", 1200, 480);
        Rendition p720 = new Rendition("720p", 2800, 720);
        Rendition p1080 = new Rendition("1080p", 5000, 1080);
        List<Rendition> ladder = List.of(p1080, p240, p720, p480);

        // Catalog: validation, lookup, search; the ladder is sorted by bitrate
        Catalog catalog = new Catalog();
        catalog.add(new Video("v1", "Space Documentary", 600, ladder));
        catalog.add(new Video("v2", "Cooking Show", 61, ladder));
        check(catalog.get("v1").ladder().get(0).equals(p240) && catalog.get("v1").ladder().get(3).equals(p1080), "ladder sorted ascending");
        check(catalog.search("space").size() == 1 && catalog.search("show").get(0).id().equals("v2"), "search");
        expectIllegal(() -> catalog.add(new Video("v1", "Dup", 10, ladder)), "duplicate id");
        expectIllegal(() -> new Video("v3", "No ladder", 10, List.of()), "needs a rendition");
        expectIllegal(() -> new Video("v3", "Zero", 0, ladder), "positive duration");
        expectIllegal(() -> catalog.get("missing"), "unknown video");
        check(catalog.get("v1").segmentCount() == 150 && catalog.get("v2").segmentCount() == 16, "segment math rounds up");

        // ABR: highest rung that fits within 80% of throughput; floor at the lowest rung
        List<Rendition> sorted = catalog.get("v1").ladder();
        check(AbrSelector.sustainable(sorted, 10_000) == 3, "fast link: 1080p");
        check(AbrSelector.sustainable(sorted, 3_000) == 1, "3000 kbps * 0.8 = 2400: 480p");
        check(AbrSelector.sustainable(sorted, 100) == 0, "very slow link: lowest rung");
        // Hysteresis: thin buffer drops at once but never climbs; healthy buffer climbs one rung and rides out dips
        check(AbrSelector.choose(sorted, 3, 1_000, 5) == 0, "thin buffer: drop to sustainable rung");
        check(AbrSelector.choose(sorted, 1, 10_000, 5) == 1, "thin buffer: do not climb");
        check(AbrSelector.choose(sorted, 1, 10_000, 30) == 2, "healthy buffer: climb one rung only");
        check(AbrSelector.choose(sorted, 3, 1_000, 30) == 3, "healthy buffer: ride out a dip");

        // Throughput estimator smooths samples
        ThroughputEstimator est = new ThroughputEstimator(0.5, 1000);
        est.sample(4000);
        check(est.estimateKbps() == 4000, "first sample seeds the estimate");
        est.sample(2000);
        check(est.estimateKbps() == 3000, "EWMA blends the next sample");

        // Streaming: segments in order, quality adapts, session ends after the last segment
        PlaybackService svc = new PlaybackService(catalog);
        PlaybackSession s = svc.start("ann", "v2", "s-ann-1");
        List<Integer> indexes = new ArrayList<>();
        Rendition first = null;
        double buffer = 0;
        for (int i = 0; i < 100; i++) {
            Optional<PlaybackSession.SegmentRequest> req = s.next(i == 0 ? 0 : 8_000, buffer);
            if (req.isEmpty()) break;
            if (first == null) first = req.get().rendition();
            indexes.add(req.get().index());
            buffer += 4;
        }
        check(indexes.size() == 16 && indexes.get(0) == 0 && indexes.get(15) == 15, "all 16 segments streamed in order");
        check(first.equals(p480), "initial estimate 1500 kbps (1200 usable) starts at 480p: " + first);
        check(s.next(8_000, 20).isEmpty(), "no segment past the end");

        // Seek jumps to the containing segment, clamped to the video
        PlaybackSession seeker = svc.start("bob", "v1", "s-bob-1");
        seeker.seek(41);
        check(seeker.next(0, 0).get().index() == 10, "seek to 41s lands on segment 10");
        seeker.seek(10_000);
        check(seeker.next(0, 0).isEmpty(), "seek past end clamps to the end");

        // Resume: heartbeats persist position; stale ones are ignored; another device resumes; finishing resets
        svc.heartbeat("s-bob-1", 1000, 120, 10);
        svc.heartbeat("s-bob-1", 900, 40, 10);
        check(svc.resumePosition("bob", "v1") == 120, "stale heartbeat ignored");
        PlaybackSession phone = svc.start("bob", "v1", "s-bob-phone");
        check(phone.next(0, 0).get().index() == 30, "new session resumes at 120s = segment 30");
        svc.heartbeat("s-bob-phone", 2000, 599, 5);
        check(svc.resumePosition("bob", "v1") == 0, "finished video restarts from zero");

        // Views count once per session after enough genuine watch time; one huge heartbeat does not count
        PlaybackSession cheat = svc.start("eve", "v1", "s-eve");
        svc.heartbeat("s-eve", 1, 10, 100_000);
        check(svc.views("v1") == 0, "delta clamped, not enough watch time yet");
        svc.heartbeat("s-eve", 2, 20, 15);
        check(svc.views("v1") == 1, "view counted after threshold");
        svc.heartbeat("s-eve", 3, 30, 15);
        svc.heartbeat("s-eve", 3, 30, 15);
        check(svc.views("v1") == 1, "a session counts once, duplicate heartbeat ignored");
        expectIllegal(() -> svc.heartbeat("nope", 1, 1, 1), "unknown session");
        expectIllegal(() -> svc.start("eve", "v1", "s-eve"), "duplicate session id");
        check(cheat.video.id().equals("v1"), "session exposes its video");

        // Concurrency: 200 viewers on 8 threads, each sends repeated heartbeats
        ExecutorService pool = Executors.newFixedThreadPool(8);
        CountDownLatch go = new CountDownLatch(1);
        long before = svc.views("v2");
        for (int i = 0; i < 200; i++) {
            final String id = "c" + i;
            svc.start("u" + i, "v2", id);
            pool.submit(() -> {
                go.await();
                for (int round = 0; round < 3; round++) {
                    for (long ts = 1; ts <= 4; ts++) svc.heartbeat(id, ts + round * 4L, (int) ts * 10, 10);
                }
                return null;
            });
        }
        go.countDown();
        pool.shutdown();
        check(pool.awaitTermination(30, TimeUnit.SECONDS), "viewers finished");
        check(svc.views("v2") - before == 200, "each of 200 sessions counted exactly once: " + (svc.views("v2") - before));

        System.out.println("OK");
    }
}
