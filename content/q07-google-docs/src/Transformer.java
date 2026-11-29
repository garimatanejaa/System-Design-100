package archetype.q07;

/**
 * Operational transformation for single-character insert and delete. {@code transform(a, b)} rewrites {@code a}
 * so it can be applied after {@code b}, given both were generated against the same document state. For all pairs
 * apply(a) then transform(b, a) yields the same text as apply(b) then transform(a, b) (property TP1), which is
 * all a central-server design needs because the server imposes one total order.
 */
final class Transformer {
    private Transformer() {}

    static Op transform(Op a, Op b) {
        if (a.kind() == Op.Kind.NOOP || b.kind() == Op.Kind.NOOP) return a;
        boolean aIns = a.kind() == Op.Kind.INSERT;
        boolean bIns = b.kind() == Op.Kind.INSERT;
        if (aIns && bIns) {
            if (a.pos() < b.pos()) return a;
            if (a.pos() > b.pos()) return a.withPos(a.pos() + 1);
            return a.site().compareTo(b.site()) < 0 ? a : a.withPos(a.pos() + 1);
        }
        if (aIns) {
            return a.pos() <= b.pos() ? a : a.withPos(a.pos() - 1);
        }
        if (bIns) {
            return a.pos() < b.pos() ? a : a.withPos(a.pos() + 1);
        }
        if (a.pos() < b.pos()) return a;
        if (a.pos() > b.pos()) return a.withPos(a.pos() - 1);
        return a.asNoop();
    }
}
