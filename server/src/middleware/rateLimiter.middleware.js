import rateLimit from "express-rate-limit";
import { env } from "../config/env.js";

const createLimiter = (max) => rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max,
    standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
    legacyHeaders: false, // Disable the `X-RateLimit-*` headers
    validate: { trustProxy: false },
    handler: (req, res) => {
        if (req.headers.accept?.includes('text/html')) {
            return res.redirect(`${env.CLIENT_URL}/?error=rate_limit`);
        }
        res.status(429).json({ error: 'Too many requests, please try again later.' });
    },
});

// Dashboard traffic must not exhaust the session and OAuth callback budget.
export const apilimiter = createLimiter(env.NODE_ENV === 'development' ? 600 : 100);
export const sessionLimiter = createLimiter(100);

export const authLimiter=rateLimit({
    windowMs:15*60*1000,
    max:20,
    validate: { trustProxy: false },
    handler: (req, res) => {
        // Redirect to frontend with error instead of showing raw JSON
        res.redirect(`${env.CLIENT_URL}/?error=rate_limit`);
    },
});
