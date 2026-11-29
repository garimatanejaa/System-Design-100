package archetype.q08;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Uniform grid index: each cell holds the ids of drivers inside it, so a radius query touches only the few cells
 * that cover the search box instead of every driver. Cells are about 1.1 km for a 0.01 degree size. Exact haversine
 * distance then filters and sorts the candidates. The grid is a hint, not the source of truth for availability
 * (the driver state CAS is), and all methods are synchronized; at scale you shard the grid by city or cell prefix.
 * The query does not wrap across the antimeridian.
 */
final class GeoGrid {
    record Candidate(String driverId, double distanceKm) {}

    private final double cellDegrees;
    private final Map<Long, Set<String>> cells = new HashMap<>();
    private final Map<String, Location> where = new HashMap<>();

    GeoGrid(double cellDegrees) {
        this.cellDegrees = cellDegrees;
    }

    synchronized void update(String driverId, Location loc) {
        Location old = where.put(driverId, loc);
        if (old != null) {
            long oldKey = key(old);
            if (oldKey == key(loc)) return;
            Set<String> oldCell = cells.get(oldKey);
            oldCell.remove(driverId);
            if (oldCell.isEmpty()) cells.remove(oldKey);
        }
        cells.computeIfAbsent(key(loc), k -> new HashSet<>()).add(driverId);
    }

    synchronized void remove(String driverId) {
        Location old = where.remove(driverId);
        if (old == null) return;
        Set<String> cell = cells.get(key(old));
        cell.remove(driverId);
        if (cell.isEmpty()) cells.remove(key(old));
    }

    /** Nearest drivers within {@code radiusKm}, closest first, at most {@code limit}. */
    synchronized List<Candidate> nearby(Location center, double radiusKm, int limit) {
        double dLat = radiusKm / 111.0;
        double dLng = radiusKm / (111.0 * Math.max(0.01, Math.cos(Math.toRadians(center.lat()))));
        long rowFrom = cell(center.lat() - dLat), rowTo = cell(center.lat() + dLat);
        long colFrom = cell(center.lng() - dLng), colTo = cell(center.lng() + dLng);
        List<Candidate> found = new ArrayList<>();
        for (long row = rowFrom; row <= rowTo; row++) {
            for (long col = colFrom; col <= colTo; col++) {
                for (String id : cells.getOrDefault(pack(row, col), Set.of())) {
                    double d = center.distanceKm(where.get(id));
                    if (d <= radiusKm) found.add(new Candidate(id, d));
                }
            }
        }
        found.sort(Comparator.comparingDouble(Candidate::distanceKm).thenComparing(Candidate::driverId));
        return found.size() > limit ? new ArrayList<>(found.subList(0, limit)) : found;
    }

    private long cell(double degrees) {
        return (long) Math.floor(degrees / cellDegrees);
    }

    long key(Location loc) {
        return pack(cell(loc.lat()), cell(loc.lng()));
    }

    private static long pack(long row, long col) {
        return (row << 32) ^ (col & 0xffffffffL);
    }
}
