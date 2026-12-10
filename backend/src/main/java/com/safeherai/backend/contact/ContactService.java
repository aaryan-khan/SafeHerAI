package com.safeherai.backend.contact;

import com.safeherai.backend.common.ApiException;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Rules for trusted contacts. Phone numbers are never logged. */
@Service
public class ContactService {

    public static final int MAX_CONTACTS = 5;

    private final ContactRepository contacts;

    public ContactService(ContactRepository contacts) {
        this.contacts = contacts;
    }

    @Transactional
    public ContactResponse add(UUID owner, ContactRequest request) {
        contacts.lockOwner(owner);
        String phone = phoneOf(request);
        if (contacts.count(owner) >= MAX_CONTACTS) {
            throw new ApiException(HttpStatus.CONFLICT, "Contact limit reached",
                    "You can have up to %d trusted contacts. Remove one to add another.".formatted(MAX_CONTACTS));
        }
        if (contacts.phoneTaken(owner, phone, null)) {
            throw duplicate();
        }
        UUID id = UUID.randomUUID();
        contacts.insert(id, owner, request.name().strip(), phone);
        return contacts.find(owner, id).orElseThrow();
    }

    @Transactional
    public ContactResponse update(UUID owner, UUID id, ContactRequest request) {
        contacts.lockOwner(owner);
        String phone = phoneOf(request);
        if (contacts.find(owner, id).isEmpty()) {
            throw notFound();
        }
        if (contacts.phoneTaken(owner, phone, id)) {
            throw duplicate();
        }
        contacts.update(owner, id, request.name().strip(), phone);
        return contacts.find(owner, id).orElseThrow();
    }

    @Transactional
    public void delete(UUID owner, UUID id) {
        if (!contacts.delete(owner, id)) {
            throw notFound();
        }
    }

    private static String phoneOf(ContactRequest request) {
        return PhoneNumbers.normalizeIndianMobile(request.phone()).orElseThrow(() -> new ApiException(
                HttpStatus.BAD_REQUEST, "Invalid phone number",
                "Enter an Indian mobile number: 10 digits starting with 6, 7, 8 or 9, with or without +91."));
    }

    private static ApiException duplicate() {
        return new ApiException(HttpStatus.CONFLICT, "Already a contact", "This number is already one of your trusted contacts.");
    }

    /** Same answer for "doesn't exist" and "belongs to someone else", so ids can't be probed. */
    private static ApiException notFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "Not found", "That contact doesn't exist.");
    }
}
