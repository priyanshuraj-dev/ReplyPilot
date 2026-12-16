// Only one worker may cross the YouTube insert boundary for a reply.
export function claimPublication(Reply, replyId) {
  return Reply.findOneAndUpdate(
    { _id: replyId, status: 'publishing', publishStartedAt: null, ytReplyId: null },
    { $set: { publishStartedAt: new Date() } },
    { returnDocument: 'after' }
  );
}

export function releasePublication(Reply, reply, retry) {
  return Reply.updateOne(
    { _id: reply._id, status: 'publishing', publishStartedAt: reply.publishStartedAt, ytReplyId: null },
    { $unset: { publishStartedAt: 1 }, $set: { status: retry ? 'publishing' : 'failed' } }
  );
}
