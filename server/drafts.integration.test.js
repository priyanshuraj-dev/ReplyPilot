import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import axios from 'axios';

test('replacement drafts, edits and publication locks', { skip: process.env.TEST_LOCAL_MONGO !== '1' }, async t => {
  const id = String(new mongoose.Types.ObjectId());
  Object.assign(process.env, {
    MONGODB_URI: 'mongodb://127.0.0.1:27027/replypilot_draft_test',
    REDIS_URL: '127.0.0.1', REDIS_PORT: '6379', REDIS_PASSWORD: '', REDIS_BULL_PREFIX: 'test-' + id,
    GOOGLE_CLIENT_ID: 'test', GOOGLE_CLIENT_SECRET: 'test', GOOGLE_REDIRECT_URI: 'test',
    SESSION_SECRET: 'local-only'.repeat(5), TOKEN_ENCRYPTION_KEY: 'local-only'.repeat(5)
  });
  const { enqueueBatch } = await import('./src/controllers/batch.controller.js');
  const { default: Video } = await import('./src/models/Video.models.js');
  const controller = await import('./src/controllers/reply.controller.js');
  const { default: Comment } = await import('./src/models/Comment.models.js');
  const { default: Reply } = await import('./src/models/Reply.models.js');
  const { default: Example } = await import('./src/models/VideoExample.models.js');
  const { default: redis, bullConnection } = await import('./src/config/redis.js');
  const queues = await import('./src/services/queue.service.js');
  await mongoose.connect(process.env.MONGODB_URI);
  t.after(async () => {
    await Reply.deleteMany({commentId: id});
    await Comment.deleteMany({videoId:id});
    await Video.deleteOne({videoId:id});
    await Example.deleteMany({ videoId: id });
    await mongoose.disconnect();
    await Promise.all([queues.classifyQueue, queues.generateQueue, queues.postReplyQueue].map(q => q.close()));
    await bullConnection.quit();
    await redis.quit();
  });
  await Reply.init();
  await Comment.create({_id:id,videoId:id,channelId:id,ytCommentId:id,text:'Thanks',classificationStatus:'done'});
  const res = { status(n){ this.code=n; return this }, json(body){ return body } };
  const fail = err => { throw err };
  await Video.create({videoId:id,channelId:id,userId:id});
  const pending = await Comment.create({videoId:id,channelId:id,ytCommentId:id+'p',text:'Hello'});
  const batch = {user:{_id:id},body:{videoId:id,personaId:id,commentIds:[id,String(pending._id)]}};
  const health = t.mock.method(axios, 'get', async () => ({data:{generation_configured:false}}));
  await enqueueBatch(batch,res,fail);
  assert.equal(res.code,503);
  health.mock.mockImplementation(async () => ({data:{generation_configured:true}}));
  const classify = t.mock.method(queues.classifyQueue,'addBulk',async () => []);
  const generate = t.mock.method(queues.generateQueue,'addBulk',async () => []);
  assert.equal((await enqueueBatch(batch,res,fail)).queued,2);
  assert.equal(classify.mock.calls[0].arguments[0][0].data.commentId,String(pending._id));
  assert.equal(generate.mock.calls[0].arguments[0][0].data.commentId,id);
  const req = {body:{text:'old draft',tone:'friendly'}, params:{id,commentId:id}};
  const first = await controller.createManualReply(req,res,fail);
  req.params.replyId=first.data.id;
  t.mock.method(axios, 'post', async () => ({data:{reply_text:'new draft',tone:'friendly'}}));
  const result = await controller.generateSingleReply(req,res,fail);
  assert.equal(result.data.finalText,'new draft');
  assert.equal(result.data.editedText,null);
  req.body.editedText='corrected';
  assert.equal((await controller.editReply(req,res,fail)).data.finalText,'corrected');
  await Reply.updateOne({commentId:id},{$set:{status:'publishing'}});
  await assert.rejects(controller.editReply(req,res,fail), {status:409});
  await assert.rejects(controller.createManualReply(req,res,fail), {code:11000});
  assert.equal((await Reply.findOne({commentId:id})).status,'publishing');
  await Reply.updateOne({commentId:id},{$set:{status:'published',ytReplyId:id,publishedAt:new Date()}});
  await assert.rejects(controller.approveReply(req,res,fail), {status:409});
  assert.equal((await Reply.findOne({commentId:id})).status,'published');
});
