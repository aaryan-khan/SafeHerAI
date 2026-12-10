package com.safeherai.backend.alert;

/** One alert to one trusted contact. Contains personal data: never log it. */
public record AlertMessage(String contactName, String phone, String text) {

    @Override
    public String toString() {
        return "AlertMessage[hidden]"; // so it can't end up in a log by accident
    }
}
