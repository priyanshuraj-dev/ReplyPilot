# ReplyPilot local setup

Run commands from the project root in PowerShell. The local MongoDB and Redis containers bind only to localhost. They use named volumes that survive a stop.

```powershell
docker compose -p replypilot-local -f compose.local.yaml up -d
```

MongoDB uses port 27027 and Redis uses 6379. The generated server and worker .env files use these ports and share the same session and encryption secrets. Keep .env files private. Do not rotate the encryption key on an existing database without migrating stored tokens.

## Credentials

- Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in server/.env. The local development worker can read missing Google credentials from that file. Both services must use the same TOKEN_ENCRYPTION_KEY. Set these values separately in production. YOUTUBE_API_KEY is optional for authenticated channel sync. Register http://localhost:5000/api/auth/google/callback as the Google OAuth redirect URI.
- In ai-service/.env set GROQ_API_KEY or HF_TOKEN for reply generation. The local classifier works independently. If restoring from a Git checkout, fetch the Git LFS weights or configure HF_REPO_ID and, for private models, HF_CLASSIFIER_TOKEN.
- Set PINECONE_API_KEY in rag/.env and configure your index if it differs from the defaults in rag/app/core/config.py. The BGE model downloads on first use.

## Launch

The ignored .python-path file selects the installed shared Python 3.11 environment on D:. Change it if you move that environment. REPLYPILOT_PYTHON overrides it. Without either, the launcher looks for per-service virtual environments.

```powershell
& 'C:\Program Files\Git\bin\bash.exe' run_all.sh
```

Open http://localhost:5173. The API listens on 5000, classification and generation on 8000, and retrieval on 8001. The launcher also starts the Node worker and the Python transcript consumer. Check the individual service logs for startup errors.

## Verification

```powershell
npm.cmd --prefix client run build
$env:TEST_LOCAL_MONGO='1'
node --test worker/*.test.js server/drafts.integration.test.js
$python = Get-Content .python-path
Push-Location ai-service
& $python -m unittest -v test_classifier test_generation test_spam
Pop-Location
docker build --check -f infra/docker/client.DOCKERFILE .
docker build --check -f infra/docker/server.DOCKERFILE .
```

Build the client with --build-arg VITE_API_URL=https://your-api-host for deployment. Supply server secrets at runtime. Containerized API deployments need database addresses reachable from inside the container and HTTPS for production cookies.

## Publishing recovery

A reply with publishStartedAt and no ytReplyId may have reached YouTube. Check the original thread before taking action. If the post exists, reconcile its YouTube ID and published state. Only after confirming that no post exists and no worker remains active should an operator clear publishStartedAt and mark the reply failed for another attempt.

## Stop the local databases

```powershell
docker compose -p replypilot-local -f compose.local.yaml stop
```
