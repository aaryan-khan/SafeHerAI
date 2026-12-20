# SafeHerAI backend image. Build from the backend/ folder:
#   docker build -t safeherai-backend .
# It contains no secrets: they are passed as environment variables when the container starts.
# See docs/deploy.md.

# ---- Stage 1: build the jar ----
FROM eclipse-temurin:21-jdk-noble AS build
WORKDIR /src
COPY .mvn .mvn
COPY mvnw pom.xml ./
RUN chmod +x mvnw && ./mvnw -B -q dependency:go-offline
COPY src src
RUN ./mvnw -B -q -DskipTests package && cp target/backend-*.jar /src/app.jar

# ---- Stage 2: run it (no compiler, no Maven, no source code) ----
FROM eclipse-temurin:21-jre-noble
RUN useradd --system --uid 10001 --no-create-home safeherai
WORKDIR /app
COPY --from=build /src/app.jar app.jar
# Never run as root.
USER safeherai
ENV SPRING_PROFILES_ACTIVE=prod
EXPOSE 8080
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=75", "-jar", "/app/app.jar"]
