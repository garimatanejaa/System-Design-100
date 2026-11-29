package archetype.q09;

import java.util.concurrent.ConcurrentHashMap;

/**
 * Orchestrates playback: opens sessions that resume where the user left off, accepts heartbeats, saves positions and
 * counts a view once per session after enough real watch time. Heartbeat deltas are clamped so a forged or buggy
 * client cannot mint views with one giant heartbeat. Thread-safe: concurrent maps plus per-session monitors.
 */
public final class PlaybackService {
    static final double VIEW_THRESHOLD_SEC = 30;
    static final double MAX_DELTA_SEC = 15;

    private final Catalog catalog;
    private final ResumeStore resume = new ResumeStore();
    private final ViewCounter views = new ViewCounter();
    private final ConcurrentHashMap<String, PlaybackSession> sessions = new ConcurrentHashMap<>();

    public PlaybackService(Catalog catalog) {
        this.catalog = catalog;
    }

    public PlaybackSession start(String user, String videoId, String sessionId) {
        Video v = catalog.get(videoId);
        PlaybackSession s = new PlaybackSession(sessionId, user, v, 0);
        if (sessions.putIfAbsent(sessionId, s) != null) throw new IllegalArgumentException("session exists: " + sessionId);
        s.seek(resume.resumeAt(user, videoId));
        return s;
    }

    public int resumePosition(String user, String videoId) {
        return resume.resumeAt(user, videoId);
    }

    public void heartbeat(String sessionId, long timestamp, int positionSec, double watchedDeltaSec) {
        PlaybackSession s = sessions.get(sessionId);
        if (s == null) throw new IllegalArgumentException("unknown session " + sessionId);
        double delta = Math.max(0, Math.min(watchedDeltaSec, MAX_DELTA_SEC));
        resume.update(s.user, s.video, timestamp, positionSec);
        if (s.addWatched(timestamp, delta, VIEW_THRESHOLD_SEC)) views.increment(s.video.id());
    }

    public long views(String videoId) {
        return views.count(videoId);
    }
}
