package archetype.q07;

/** A single-character edit made against a known document state. NOOP is what a delete becomes when its target is already gone. */
public record Op(Kind kind, int pos, char ch, String site) {
    public enum Kind { INSERT, DELETE, NOOP }

    public static Op insert(int pos, char ch, String site) {
        return new Op(Kind.INSERT, pos, ch, site);
    }

    public static Op delete(int pos, String site) {
        return new Op(Kind.DELETE, pos, '\0', site);
    }

    Op withPos(int newPos) {
        return new Op(kind, newPos, ch, site);
    }

    Op asNoop() {
        return new Op(Kind.NOOP, pos, ch, site);
    }

    /** Applies this op to {@code doc}; rejects positions outside the document. */
    public void apply(StringBuilder doc) {
        switch (kind) {
            case INSERT -> {
                if (pos < 0 || pos > doc.length()) throw new IllegalArgumentException("insert out of range: " + pos);
                doc.insert(pos, ch);
            }
            case DELETE -> {
                if (pos < 0 || pos >= doc.length()) throw new IllegalArgumentException("delete out of range: " + pos);
                doc.deleteCharAt(pos);
            }
            case NOOP -> { }
        }
    }
}
