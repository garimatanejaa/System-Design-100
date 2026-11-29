package archetype.q08;

/** OFFLINE and AVAILABLE are the only states a driver may toggle themselves; RESERVED and ON_TRIP belong to a trip. */
public enum DriverState { OFFLINE, AVAILABLE, RESERVED, ON_TRIP }
