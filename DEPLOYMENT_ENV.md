# ReplyPilot deployment settings

Use each block in the named service's hosting settings. Replace every example hostname and placeholder. Keep real credentials out of this file. The examples assume private networking between backend services, TLS Redis on database 0, and a public HTTPS frontend and API.

## Frontend — client

Build with `npm run build` from `client` and serve `dist`. Configure SPA routes to serve index.html. Rebuild after changing the API origin.

```dotenv
VITE_API_URL=https://api.example.com
```

## API and Node worker — server and worker

Apply this block to both services. Run `npm start` separately in each directory. Let the API host supply PORT, or set PORT=5000. The worker runs continuously without an HTTP port.

```dotenv
NODE_ENV=production
MONGODB_URI=<production MongoDB connection string including database>
REDIS_URL=rediss://default:<URL-encoded-password>@redis.example.com:6379
REDIS_BULL_PREFIX=replypilot-prod
GOOGLE_CLIENT_ID=<OAuth web client ID>
GOOGLE_CLIENT_SECRET=<OAuth web client secret>
GOOGLE_REDIRECT_URI=https://api.example.com/api/auth/google/callback
SESSION_SECRET=<random secret of at least 32 characters>
TOKEN_ENCRYPTION_KEY=<different random secret of at least 32 characters>
CLIENT_URL=https://app.example.com
CORS_WHITELIST=https://app.example.com
AI_SERVICE_URL=http://ai.internal:8000
```

Add this to the Node worker as well.

```dotenv
RAG_SERVICE_URL=http://rag.internal:8001
```

The authenticated YouTube flow uses OAuth. Set YOUTUBE_API_KEY only for public API calls. Enable YouTube Data API v3 in the Google project. Register the exact GOOGLE_REDIRECT_URI in the web client's redirect URIs. Use CLIENT_URL for the JavaScript origin if configured. Use the same encryption key across services and preserve it when migrating existing encrypted tokens.

## Both Python services and the transcript consumer

Apply this block to all three processes. Use the same Redis instance and port as the Node services. Match REDIS_USE_TLS to the provider. Use a dedicated production Redis instance because some cache keys do not use REDIS_BULL_PREFIX.

```dotenv
APP_ENV=production
DEBUG=false
REDIS_HOST=redis.example.com
REDIS_PORT=6379
REDIS_USERNAME=default
REDIS_PASSWORD=<Redis password>
REDIS_USE_TLS=true
```

## AI service — ai-service

Add these settings. Run `python -m uvicorn app.main:app --host 0.0.0.0 --port 8000`. Match the actual port to AI_SERVICE_URL. Choose one provider. Groq takes priority when both are set.

```dotenv
RAG_SERVICE_URL=http://rag.internal:8001
GROQ_API_KEY=<Groq key>
# Alternative provider
# HF_TOKEN=<Hugging Face inference token>
# Optional provider model overrides
# LLM_MODEL_NAME=<Groq model ID>
# HF_MODEL_NAME=<Hugging Face model ID>
```

Deploy the full classifier weights in app/model_files, or set HF_REPO_ID to a compatible fine-tuned classifier repository and HF_CLASSIFIER_TOKEN if private. Check /health for classifier readiness and generation_configured. A configured key still needs a successful generation test.

## Retrieval API and transcript consumer — rag

Add these settings to both processes. Run `python -m uvicorn app.main:app --host 0.0.0.0 --port 8001` and separately `python -m app.worker.queue_consumer`. Match the API port to RAG_SERVICE_URL. Keep the Python endpoints internal. Check /health/ready for Redis and Pinecone connectivity.

```dotenv
PINECONE_API_KEY=<Pinecone key>
PINECONE_INDEX_NAME=yt-rag
PINECONE_DIMENSION=768
PINECONE_METRIC=cosine
BGE_MODEL_NAME=BAAI/bge-base-en-v1.5
BGE_DEVICE=cpu
BGE_PRELOAD=false
```

The index settings above match the bundled embedding configuration. BGE_PRELOAD=false defers loading until the first request. Allow enough memory and model download access.
