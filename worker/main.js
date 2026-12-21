import { connectdb, disconnectdb } from "./config/db.js";
import redis, { bullConnection } from "./config/redis.js";
import logger from "./utils/logger.js";
import workers from "./tasks/index.js";
import { initScheduler, schedulerWorker } from "./tasks/scheduler.js";
import { createServer } from "node:http";
const MAX_RETRY_DELAY_MS = 60_000;   // cap at 60 seconds
const INITIAL_RETRY_DELAY_MS = 5_000; // start at 5 seconds

async function startWorker() {
    let attempt = 0;

    while (true) {
        try {
            attempt++;
            // Connect to Database
            await connectdb();
            logger.info("Worker process connected to MongoDB");

            // Initialize the recurring scheduler
            await initScheduler();

            // The workers are already initialized when imported from ./tasks/index.js
            // We just need to keep the process alive and handle shutdown
            logger.info("BullMQ Worker Service started successfully");
            return; // success — exit the retry loop

        } catch (error) {
            const delay = Math.min(INITIAL_RETRY_DELAY_MS * 2 ** (attempt - 1), MAX_RETRY_DELAY_MS);
            logger.warn(
                `Failed to start worker service (attempt ${attempt}): ${error.message}. ` +
                `Retrying in ${delay / 1000}s...`
            );
            await new Promise((r) => setTimeout(r, delay));
        }
    }
}

// Graceful shutdown (idempotent across SIGTERM / SIGINT)
let shutdownPromise = null;

const closeHttpServer = (httpServer) =>
    new Promise((resolve, reject) => {
        if (!httpServer || !httpServer.listening) {
            resolve();
            return;
        }
        httpServer.close((error) => {
            if (error) reject(error);
            else resolve();
        });
        // Close idle keep-alive sockets so Docker/Render stops don't hang waiting for keep-alive timeout
        httpServer.closeIdleConnections?.();
    });

const closeRedisConnections = async () => {
    const tasks = [];

    if (redis.isOpen) {
        tasks.push(
            redis.quit().catch((err) => {
                if (err?.message?.includes("The client is closed")) return;
                throw err;
            })
        );
    }

    if (bullConnection.status !== "end") {
        tasks.push(
            bullConnection.quit().catch((err) => {
                if (err?.message?.includes("Connection is closed")) return;
                throw err;
            })
        );
    }

    const results = await Promise.allSettled(tasks);
    const failures = results.filter((r) => r.status === "rejected");
    if (failures.length > 0) {
        for (const f of failures) {
            logger.error(`Error closing Redis connection: ${f.reason?.message || f.reason}`);
        }
        return false;
    }
    logger.info("Redis connections closed.");
    return true;
};

const shutdown = (signal) => {
    if (shutdownPromise) {
        logger.info(`${signal} received while shutdown is already in progress.`);
        return shutdownPromise;
    }

    shutdownPromise = (async () => {
        logger.info(`${signal} received. Shutting down worker process...`);
        let hasError = false;

        // 1. Stop accepting new HTTP requests immediately and drain existing ones
        const httpClosePromise = closeHttpServer(server)
            .then(() => {
                logger.info("HTTP health server closed.");
            })
            .catch((error) => {
                hasError = true;
                logger.error(`Error closing HTTP health server: ${error.message}`);
            });

        // 2. Close all BullMQ workers independently so one failure doesn't block others
        const allWorkers = [...workers, schedulerWorker];
        const workerResults = await Promise.allSettled(
            allWorkers.map(async (w) => {
                logger.info(`Closing worker: ${w.name}`);
                await w.close();
            })
        );

        for (let i = 0; i < workerResults.length; i++) {
            const result = workerResults[i];
            if (result.status === "rejected") {
                const msg = result.reason?.message || String(result.reason);
                if (msg.includes("Connection is closed")) {
                    logger.warn(`Worker ${allWorkers[i].name} closed with shared connection already closed.`);
                } else {
                    hasError = true;
                    logger.error(`Failed to close worker ${allWorkers[i].name}: ${msg}`);
                }
            }
        }
        logger.info("All BullMQ workers closed.");

        // 3. Ensure HTTP server finished draining
        await httpClosePromise;

        // 4. Disconnect from MongoDB
        try {
            await disconnectdb();
            logger.info("Database connection closed.");
        } catch (error) {
            hasError = true;
            logger.error(`Error disconnecting from MongoDB: ${error.message}`);
        }

        // 5. Close shared Redis connections after workers and DB are done
        const redisClosedCleanly = await closeRedisConnections();
        if (!redisClosedCleanly) {
            hasError = true;
        }

        process.exit(hasError ? 1 : 0);
    })();

    return shutdownPromise;
};

const PORT = process.env.PORT || 10000;

const server = createServer((req, res) => {
    if (req.url === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({
            status: "ok",
            service: "replypilot-worker"
        }));
        return;
    }

    res.writeHead(404);
    res.end("Not Found");
});

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

server.listen(PORT, "0.0.0.0", () => {
    logger.info(`Worker health server listening on port ${PORT}`);
});
// Start the service
startWorker();

