import { claimPublication, releasePublication } from '../utils/publication.js';
import { Worker } from 'bullmq';
import { env } from '../config/env.js';
import { bullConnection } from '../config/redis.js';
import Reply from '../models/Reply.models.js';
import Comment from '../models/Comment.models.js';
import Video from '../models/Video.models.js';
import { getValidYoutubeToken } from '../utils/youtubeToken.helper.js';
import { buildYoutubeClient } from '../utils/youtubeClient.js';
import logger from '../utils/logger.js';

export const postReplyWorker = new Worker(
  'post-reply',
  async (job) => {
    const { replyId } = job.data;

    let reply;
    let insertStarted = false;
    try {
      reply = await claimPublication(Reply, replyId);

      if (!reply) {
        logger.warn(`PostReply Job ${job.id}: Reply ${replyId} not found, already being published, or already published.`);
        return { success: true, status: 'already_handled' };
      }

      // Ensure we have final text to post
      const textToPost = reply.finalText || reply.editedText || reply.generatedText;
      if (!textToPost) {
          throw new Error(`Reply ${replyId} has no text to post`);
      }

      // 2. Fetch the Comment to get the video ID
      const comment = await Comment.findById(reply.commentId);
      if (!comment) {
          throw new Error('Associated comment not found');
      }

      // 3. Fetch the Video to get the owner (userId)
      const video = await Video.findOne({ videoId: comment.videoId });
      if (!video) {
          throw new Error(`Video ${comment.videoId} not found`);
      }

      // 4. Fetch the valid YouTube Access Token for the user
      const accessToken = await getValidYoutubeToken(video.userId.toString());
      
      // 5. Build the YouTube Client and post the comment
      const youtube = buildYoutubeClient(accessToken);
      
      insertStarted = true;
      const response = await youtube.comments.insert({
        part: ['snippet'],
        requestBody: {
          snippet: { parentId: comment.ytCommentId, textOriginal: textToPost }
        }
      }, { retry: false });
      const ytReplyId = response.data.id;
      if (!ytReplyId) throw new Error('YouTube returned no reply ID');

      // 6. Update the Reply document to 'published'
      reply.ytReplyId = ytReplyId;
      reply.status = 'published';
      reply.publishedAt = new Date();
      await reply.save();

      // 7. Increment comment.replyCount at most once per reply (retries must not double-count)
      const claimResult = await Reply.updateOne(
        { _id: replyId, replyCountCredited: { $ne: true } },
        { $set: { replyCountCredited: true } }
      );
      if (claimResult.modifiedCount > 0) {
        try {
          await Comment.findByIdAndUpdate(comment._id, { $inc: { replyCount: 1 } });
        } catch (incErr) {
          await Reply.updateOne({ _id: replyId }, { $set: { replyCountCredited: false } });
          throw incErr;
        }
      }

      logger.info(`PostReply Job ${job.id} completed. Posted reply to ${comment.ytCommentId}`);
      return { success: true, ytReplyId };

    } catch (error) {
      logger.error(`PostReply Job ${job.id} failed:`, error.message);
      
      // A timeout can mean YouTube accepted the insert. Never replay an uncertain post.
      const code = error.response?.status;
      const declined = code >= 400 && code < 500 && code !== 408;
      if (reply && (!insertStarted || declined)) {
        const retry = job.attemptsMade + 1 < (job.opts.attempts || 1);
        await releasePublication(Reply, reply, retry);
      } else if (reply) {
        logger.error(`Verify reply ${replyId} on YouTube before clearing publishStartedAt`);
        job.discard();
      }
      throw error;
    }
  },
  {
    connection: bullConnection,
    prefix: env.REDIS_BULL_PREFIX,
    concurrency: 5,
  }
);
