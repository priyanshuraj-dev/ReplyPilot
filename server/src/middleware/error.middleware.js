import { env } from "../config/env.js";
import logger from '../utils/logger.js';

function globalErrorHandler(error, req, res, next) {
  if (error.name === 'DocumentNotFoundError' || (error.code === 11000 && error.keyPattern?.commentId)) {
    return res.status(409).json({ error: 'Reply changed or already published. Refresh before trying again.' });
  }
  const status = error.status || error.statusCode || 500;

  logger.error(`${req.method} ${req.path} → ${status}`, {
    message: error.message,
    stack:   env.NODE_ENV === 'development' ? error.stack : undefined,
  });

  if (error?.response?.data?.error?.code === 403) {
    const reason = error.response.data.error;
    if (reason.errors?.some(e => e.reason === 'accessNotConfigured') ||
        reason.details?.some(e => e.reason === 'SERVICE_DISABLED') ||
        /YouTube Data API v3 has not been used/i.test(reason.message)) {
      return res.status(403).json({
        error: 'Enable YouTube Data API v3 in the Google Cloud project used for sign-in. Wait a few minutes, then sync again.',
      });
    }
    return res.status(403).json({
      error: 'YouTube API quota exceeded or permission denied',
      details: error.response.data.error.message,
    });
  }

  res.status(status).json({
    error:   error.message || 'Internal server error',
    ...(env.NODE_ENV === 'development' && { stack: error.stack }),
  });
}
export default globalErrorHandler;
