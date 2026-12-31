package com.safeherai.backend.place;

/**
 * One search result.
 *
 * @param name      the place's own name, e.g. "Andheri Station (W)"
 * @param detail    where it is, e.g. "Andheri West, Mumbai, Maharashtra"; may be empty
 * @param latitude  where to move the map
 * @param longitude where to move the map
 * @param kind      OpenStreetMap's type for it, e.g. "bus_stop" or "station"; may be null
 */
public record Place(String name, String detail, double latitude, double longitude, String kind) {
}
