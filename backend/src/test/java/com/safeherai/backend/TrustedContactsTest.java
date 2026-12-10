package com.safeherai.backend;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

/** Trusted contacts (Milestone 8): only the owner can see or change them. */
class TrustedContactsTest extends IntegrationTest {

    private String token;

    @BeforeEach
    void setUp() throws Exception {
        token = json(register(uniqueEmail()), "$.accessToken");
    }

    @Test
    void contactsRequireLogin() throws Exception {
        mockMvc.perform(get("/api/v1/contacts")).andExpect(status().isUnauthorized());
    }

    @Test
    void addListEditAndDelete() throws Exception {
        String id = json(add(token, "Asha", "98765 43210").andExpect(status().isCreated())
                .andExpect(jsonPath("$.name").value("Asha"))
                .andExpect(jsonPath("$.phone").value("+919876543210"))
                .andReturn().getResponse().getContentAsString(), "$.id");

        list(token).andExpect(jsonPath("$.items.length()").value(1)).andExpect(jsonPath("$.max").value(5));

        mockMvc.perform(put("/api/v1/contacts/" + id).header("Authorization", "Bearer " + token)
                        .contentType(MediaType.APPLICATION_JSON).content(body("Asha Didi", "+91 91234 56789")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Asha Didi"))
                .andExpect(jsonPath("$.phone").value("+919123456789"));

        mockMvc.perform(delete("/api/v1/contacts/" + id).header("Authorization", "Bearer " + token))
                .andExpect(status().isNoContent());
        list(token).andExpect(jsonPath("$.items.length()").value(0));
    }

    @Test
    void invalidInputIsRejected() throws Exception {
        add(token, "Asha", "12345").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.title").value("Invalid phone number"));
        add(token, "Asha", "+44 7911 123456").andExpect(status().isBadRequest());
        add(token, "<script>", "9876543210").andExpect(status().isBadRequest());
        add(token, "", "9876543210").andExpect(status().isBadRequest());
        add(token, "A".repeat(51), "9876543210").andExpect(status().isBadRequest());
        list(token).andExpect(jsonPath("$.items.length()").value(0));
    }

    @Test
    void atMostFiveContactsAndNoDuplicates() throws Exception {
        for (int i = 0; i < 5; i++) {
            add(token, "Contact " + i, "98765432" + i + "0").andExpect(status().isCreated());
        }
        add(token, "Sixth", "9000000000").andExpect(status().isConflict())
                .andExpect(jsonPath("$.title").value("Contact limit reached"));

        String other = json(register(uniqueEmail()), "$.accessToken");
        add(other, "Asha", "9876543210").andExpect(status().isCreated());
        add(other, "Asha again", "+91 98765 43210").andExpect(status().isConflict())
                .andExpect(jsonPath("$.title").value("Already a contact"));
    }

    @Test
    void nobodyElseCanSeeOrChangeYourContacts() throws Exception {
        String id = json(add(token, "Asha", "9876543210").andReturn().getResponse().getContentAsString(), "$.id");
        String stranger = json(register(uniqueEmail()), "$.accessToken");

        list(stranger).andExpect(jsonPath("$.items.length()").value(0));
        mockMvc.perform(put("/api/v1/contacts/" + id).header("Authorization", "Bearer " + stranger)
                        .contentType(MediaType.APPLICATION_JSON).content(body("Hacked", "9000000000")))
                .andExpect(status().isNotFound());
        mockMvc.perform(delete("/api/v1/contacts/" + id).header("Authorization", "Bearer " + stranger))
                .andExpect(status().isNotFound());

        list(token).andExpect(jsonPath("$.items[0].name").value("Asha"));
    }

    @Test
    void deletingAnAccountDeletesItsContacts() throws Exception {
        String email = uniqueEmail();
        String own = json(register(email), "$.accessToken");
        add(own, "Asha", "9876543210").andExpect(status().isCreated());
        jdbc.update("DELETE FROM users WHERE email = ?", email);
        Integer left = jdbc.queryForObject(
                "SELECT count(*) FROM trusted_contacts c LEFT JOIN users u ON u.id = c.owner_id WHERE u.id IS NULL", Integer.class);
        assertThat(left).isZero();
    }

    private ResultActions add(String token, String name, String phone) throws Exception {
        return mockMvc.perform(post("/api/v1/contacts").header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON).content(body(name, phone)));
    }

    private ResultActions list(String token) throws Exception {
        return mockMvc.perform(get("/api/v1/contacts").header("Authorization", "Bearer " + token));
    }

    private static String body(String name, String phone) {
        return "{\"name\":\"%s\",\"phone\":\"%s\"}".formatted(name, phone);
    }
}
