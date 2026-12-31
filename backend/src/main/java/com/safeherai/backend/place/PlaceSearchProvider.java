package com.safeherai.backend.place;

import java.util.List;

/** Finds places by name. The real one is {@link PhotonPlaceSearchProvider}; tests use a fake. */
public interface PlaceSearchProvider {

    /**
     * @param text  what the user typed (already trimmed and checked for length)
     * @param near  where to prefer results, usually the middle of the map; may be null
     * @param limit the most places to return
     */
    List<Place> search(String text, Near near, int limit);

    /** Credit line the app shows under the results. */
    String attribution();

    record Near(double latitude, double longitude) {
    }
}
