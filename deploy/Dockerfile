FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
COPY requirements-sync.txt .
RUN --mount=type=secret,id=build_ca,target=/etc/ssl/certs/ca-certificates.crt \
    python -m pip install --no-cache-dir -r requirements-sync.txt \
    && groupadd --gid 10001 eqcoach \
    && useradd --uid 10001 --gid eqcoach --home-dir /data --no-create-home --shell /usr/sbin/nologin eqcoach \
    && install -d -m 0700 -o eqcoach -g eqcoach /data
COPY --chmod=0444 sync_server.py .
USER eqcoach
EXPOSE 8300
CMD ["python", "-m", "uvicorn", "sync_server:app", "--host", "0.0.0.0", "--port", "8300", "--workers", "1", "--no-access-log"]
