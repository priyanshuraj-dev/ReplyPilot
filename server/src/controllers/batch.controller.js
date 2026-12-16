import Comment from '../models/Comment.models.js';
import Video from '../models/Video.models.js';
import Persona from '../models/Persona.models.js';
import axios from 'axios';
import { env } from '../config/env.js';
import { enqueueClassifyBulk, generateQueue, getJobStatus } from '../services/queue.service.js';
import logger from '../utils/logger.js';

const ENQUEUE_CHUNK = 200;

export async function enqueueBatch(req, res, next) {
  try {
    const userId = req.user._id;
    let { videoId, commentIds, tone = 'friendly', personaId } = req.body;

    if (!videoId) return res.status(400).json({ error: 'videoId is required' });

    if (!personaId) {
      const defaultPersona = await Persona.findOne({ userId, isDefault: true }).lean();
      if (defaultPersona) {
        personaId = defaultPersona._id.toString();
      }
    }

    const video = await Video.findOne({ videoId, userId }).lean();
    if (!video) {
      return res
        .status(403)
        .json({ error: 'Video not found or does not belong to you' });
    }

    if (commentIds !== undefined && (!Array.isArray(commentIds) || !commentIds.length)) {
      return res.status(400).json({ error: 'Select at least one comment.' });
    }
    const filter = { videoId, isReply: false, classificationStatus: { $in: ['pending', 'failed'] } };
    if (commentIds) {
      filter._id = { $in: commentIds };
      filter.classificationStatus.$in.push('done');
    }
    const comments = await Comment.find(filter).select('classificationStatus isEnglish isSpam').lean();
    const eligible = comments.filter(c => !c.isSpam);
    if (!eligible.length) return res.json({ message: 'No eligible comments to process', queued: 0 });

    try {
      const { data } = await axios.get(env.AI_SERVICE_URL + '/health', { timeout: 5000 });
      if (data.generation_configured === false) {
        return res.status(503).json({ error: 'Configure HF_TOKEN or GROQ_API_KEY in ai-service/.env before generating replies.' });
      }
    } catch {
      return res.status(503).json({ error: 'AI service unavailable. Try again after it starts.' });
    }

    let queued = 0;
    for (const done of [false, true]) {
      const jobs = eligible.filter(c => (c.classificationStatus === 'done') === done).map(c => {
        const commentId = String(c._id);
        const name = done ? 'generate' : 'classify';
        return {
          name,
          data: { commentId, videoId, tone, personaId: personaId || null, isEnglish: c.isEnglish },
          opts: { jobId: name + '-' + commentId, removeOnComplete: true, removeOnFail: true },
        };
      });
      for (let i = 0; i < jobs.length; i += ENQUEUE_CHUNK) {
        const chunk = jobs.slice(i, i + ENQUEUE_CHUNK);
        if (done) await generateQueue.addBulk(chunk);
        else await enqueueClassifyBulk(chunk);
        queued += chunk.length;
      }
    }
    logger.info('Batch queued for ' + queued + ' comments');
    return res.status(202).json({ message: queued + ' comments queued for processing', queued });
  } catch (err) {
    next(err);
  }
}

export async function getBatchStatus(req, res, next) {
  try {
    const status = await getJobStatus(req.params.jobId);
    if (!status) return res.status(404).json({ error: 'Job not found' });
    return res.json({ data: status });
  } catch (err) {
    next(err);
  }
}