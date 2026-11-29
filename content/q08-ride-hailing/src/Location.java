package archetype.q08;

/** WGS84 point. Distance is great-circle (haversine) in kilometres. */
public record Location(double lat, double lng) {
    private static final double EARTH_KM = 6371.0088;

    public Location {
        if (lat < -90 || lat > 90 || lng < -180 || lng > 180) throw new IllegalArgumentException("bad coordinates");
    }

    public double distanceKm(Location o) {
        double dLat = Math.toRadians(o.lat - lat);
        double dLng = Math.toRadians(o.lng - lng);
        double a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
                + Math.cos(Math.toRadians(lat)) * Math.cos(Math.toRadians(o.lat)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
        return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(a)));
    }
}
