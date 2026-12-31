package com.safeherai.backend.route;

/**
 * How someone travels on a Safe Journey (Milestone 14).
 * Walk, car and cycle have routes from openrouteservice. Bus, metro and train don't: openrouteservice
 * has no public-transport routing, so those journeys use a timer only.
 */
public enum TravelMode {
    WALK("foot-walking", "walking"),
    /** Cab, auto or own car. */
    CAR("driving-car", "driving"),
    CYCLE("cycling-regular", "cycling"),
    /** Bus, metro or train: no routes, a timer only. */
    TRANSIT(null, null);

    private final String orsProfile;
    private final String word;

    TravelMode(String orsProfile, String word) {
        this.orsProfile = orsProfile;
        this.word = word;
    }

    /** openrouteservice's name for this way of travelling, or null if it has no routes. */
    public String orsProfile() {
        return orsProfile;
    }

    /** For messages: "No walking route was found." */
    public String word() {
        return word;
    }

    public boolean hasRoutes() {
        return orsProfile != null;
    }
}
