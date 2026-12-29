# SafeHerAI AI service image, for the server (see docs/server-setup.md).
# On your Mac you still run it with Python directly (ai-service/README.md).
# It contains no secrets: AI_SERVICE_TOKEN is passed when the container starts.
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
RUN useradd --system --uid 10002 --no-create-home safeherai-ai
WORKDIR /app

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY app app

# Never run as root.
USER safeherai-ai
EXPOSE 8000
# Listens on all addresses INSIDE the container. It is only reachable from the backend on the
# private Docker network: the compose file publishes no port for it.
# --no-access-log: no request lines in the logs at all.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]
