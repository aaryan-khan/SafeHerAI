package com.safeherai.backend.place;

import java.util.List;

/** Up to a few places, best match first, and the credit line to show under them. */
public record PlaceSearchResponse(List<Place> places, String attribution) {
}
