package com.safeherai.backend.contact;

import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/** The logged-in user's own trusted contacts. Nobody else can see them, moderators included. */
@RestController
@RequestMapping("/api/v1/contacts")
public class ContactController {

    private final ContactRepository contacts;
    private final ContactService service;

    public ContactController(ContactRepository contacts, ContactService service) {
        this.contacts = contacts;
        this.service = service;
    }

    public record ContactList(List<ContactResponse> items, int max) {
    }

    @GetMapping
    public ContactList list(@AuthenticationPrincipal Jwt jwt) {
        return new ContactList(contacts.findByOwner(owner(jwt)), ContactService.MAX_CONTACTS);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public ContactResponse add(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody ContactRequest request) {
        return service.add(owner(jwt), request);
    }

    @PutMapping("/{id}")
    public ContactResponse update(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
            @Valid @RequestBody ContactRequest request) {
        return service.update(owner(jwt), id, request);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        service.delete(owner(jwt), id);
    }

    private static UUID owner(Jwt jwt) {
        return UUID.fromString(jwt.getSubject());
    }
}
