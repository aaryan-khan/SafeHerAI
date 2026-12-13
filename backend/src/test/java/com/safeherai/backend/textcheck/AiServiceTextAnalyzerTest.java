package com.safeherai.backend.textcheck;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.jsonPath;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withException;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import java.net.SocketTimeoutException;
import java.time.Duration;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

/** The AI service client, against a fake HTTP server. The JSON matches ai-service/app/main.py. */
class AiServiceTextAnalyzerTest {

    private static final String TOKEN = "test-token-0123456789abcdef0123456789abcdef";

    private record Setup(MockRestServiceServer server, AiServiceTextAnalyzer analyzer) {
    }

    private static Setup setup(String token) {
        RestClient.Builder builder = RestClient.builder().baseUrl("http://ai.example");
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
        AiServiceProperties props = new AiServiceProperties("http://ai.example", token, Duration.ofSeconds(1),
                Duration.ofSeconds(2), Duration.ofSeconds(15), false, new AiServiceProperties.PerAccount(60, Duration.ofMinutes(10)));
        return new Setup(server, new AiServiceTextAnalyzer(props, builder.build()));
    }

    @Test
    void sendsTheTextWithTheTokenAndReadsTheAnswer() {
        Setup s = setup(TOKEN);
        s.server().expect(requestTo("http://ai.example/v1/analyze-text"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(header("X-Internal-Token", TOKEN))
                .andExpect(jsonPath("$.text").value("He followed me, 98765 43210"))
                .andRespond(withSuccess("""
                        {"personalInfo":[{"kind":"PHONE","start":16,"end":27}],"personalInfoKinds":["PHONE"],
                         "suggestedCategory":{"category":"STALKING","confidence":0.86},
                         "categoryModel":{"version":"synthetic-v1","trainedOn":"125 synthetic examples"}}
                        """, MediaType.APPLICATION_JSON));

        TextAnalysis a = s.analyzer().analyze("He followed me, 98765 43210").orElseThrow();
        assertThat(a.personalInfoKinds()).containsExactly("PHONE");
        assertThat(a.suggestedCategory()).isEqualTo("STALKING");
        assertThat(a.confidence()).isEqualTo(0.86);
        assertThat(a.modelVersion()).isEqualTo("synthetic-v1");
        s.server().verify();
    }

    @Test
    void noSuggestionIsKeptAsNoSuggestion() {
        Setup s = setup(TOKEN);
        s.server().expect(requestTo("http://ai.example/v1/analyze-text")).andRespond(withSuccess("""
                {"personalInfo":[],"personalInfoKinds":[],"suggestedCategory":null,
                 "categoryModel":{"version":"synthetic-v1","trainedOn":"x"}}
                """, MediaType.APPLICATION_JSON));
        TextAnalysis a = s.analyzer().analyze("ok then").orElseThrow();
        assertThat(a.personalInfoKinds()).isEmpty();
        assertThat(a.suggestedCategory()).isNull();
        assertThat(a.confidence()).isNull();
    }

    @Test
    void unknownKindsAndCategoriesFromTheServiceAreDropped() {
        Setup s = setup(TOKEN);
        s.server().expect(requestTo("http://ai.example/v1/analyze-text")).andRespond(withSuccess("""
                {"personalInfoKinds":["PHONE","SOMETHING; DROP TABLE"],
                 "suggestedCategory":{"category":"DANGER","confidence":0.9},
                 "categoryModel":{"version":"synthetic-v1"}}
                """, MediaType.APPLICATION_JSON));
        TextAnalysis a = s.analyzer().analyze("text here").orElseThrow();
        assertThat(a.personalInfoKinds()).isEqualTo(List.of("PHONE"));
        assertThat(a.suggestedCategory()).isNull();
    }

    @Test
    void slowServiceMeansNoHints() {
        Setup s = setup(TOKEN);
        s.server().expect(requestTo("http://ai.example/v1/analyze-text")).andRespond(withException(new SocketTimeoutException()));
        assertThat(s.analyzer().analyze("some text")).isEmpty();
    }

    @Test
    void wrongTokenOrServerErrorMeansNoHints() {
        Setup s = setup(TOKEN);
        s.server().expect(requestTo("http://ai.example/v1/analyze-text")).andRespond(withStatus(HttpStatus.UNAUTHORIZED));
        assertThat(s.analyzer().analyze("some text")).isEmpty();

        Setup s2 = setup(TOKEN);
        s2.server().expect(requestTo("http://ai.example/v1/analyze-text")).andRespond(withSuccess("not json", MediaType.APPLICATION_JSON));
        assertThat(s2.analyzer().analyze("some text")).isEmpty();
    }

    @Test
    void withoutATokenTheServiceIsNeverCalled() {
        Setup s = setup("");
        assertThat(s.analyzer().analyze("some text")).isEmpty();
        s.server().verify(); // no request was expected, and none was made
    }
}
