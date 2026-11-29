package archetype.q10;

/** The client committed against a stale version: someone else changed the file first. Carries the current version. */
public final class VersionConflictException extends RuntimeException {
    public final int currentVersion;

    public VersionConflictException(String path, int currentVersion) {
        super("conflict on " + path + ": server is at version " + currentVersion);
        this.currentVersion = currentVersion;
    }
}
