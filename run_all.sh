#!/bin/bash

# A unified script to start all ReplyPilot services on both Linux and Windows

# Default ports:
# rag: 8001
# ai-service: 8000
# server: 5000
# client: 5173

# Trap CTRL+C (SIGINT) and kill all background processes
cleanup() {
    echo ""
    echo "Shutting down all services..."
    # The `jobs -p` command lists all PIDs of background jobs started in this shell
    kill $(jobs -p) 2>/dev/null
    wait $(jobs -p) 2>/dev/null
    echo "All services terminated safely."
    exit 0
}

# Register the cleanup function for termination signals
trap cleanup SIGINT SIGTERM

cd "$(dirname "$0")" || exit 1
if [ -z "${REPLYPILOT_PYTHON:-}" ] && [ -f .python-path ]; then
    IFS= read -r REPLYPILOT_PYTHON < .python-path
    REPLYPILOT_PYTHON=${REPLYPILOT_PYTHON%$'\r'}
fi

echo "Starting all ReplyPilot services..."
echo "======================================"

# 1. Start Client (Vite) on port 5173
echo "-> Starting Client on port 5173..."
(cd client && PORT=5173 npm run dev) &

# 2. Start Server (Node.js) on port 5000
echo "-> Starting Server on port 5000..."
(cd server && PORT=5000 npm run dev) &

# 3. Start Worker (Node.js)
echo "-> Starting Worker..."
(cd worker && npm run dev) &

# Helper function to activate venv and run uvicorn
start_python_service() {
    local service_dir=$1
    local port=$2
    local module=${3:-uvicorn}
    echo "-> Starting $service_dir ($module, $port)..."
    (
        cd "$service_dir" || exit 1
        
        # Activate virtual environment across different OS
        if [ -n "${REPLYPILOT_PYTHON:-}" ]; then
            : # Shared interpreter supplied by the environment or .python-path
        elif [ -f ".venv/Scripts/activate" ]; then
            # Windows / Git Bash
            source .venv/Scripts/activate
        elif [ -f ".venv/bin/activate" ]; then
            # Linux / Mac
            source .venv/bin/activate
        else
            echo "Warning: Virtual environment not found for $service_dir"
        fi
        
        local interpreter="${REPLYPILOT_PYTHON:-python}"
        if [ "$module" = uvicorn ]; then
            exec "$interpreter" -m uvicorn app.main:app --host 0.0.0.0 --port "$port"
        fi
        exec "$interpreter" -m "$module"
    ) &
}

# 4. Start AI-Service (Uvicorn) on port 8000
start_python_service "ai-service" 8000

# 5. Start RAG (Uvicorn) on port 8001
start_python_service "rag" 8001
start_python_service "rag" "background" app.worker.queue_consumer

echo "======================================"
echo "All services started in the background!"
echo "Press Ctrl+C to stop all services at once."
wait
