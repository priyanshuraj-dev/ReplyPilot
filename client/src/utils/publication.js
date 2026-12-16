// A YouTube receipt takes precedence over a stale review status.
export function normalizePublication(reply) {
  if (reply.ytReplyId || reply.publishedAt) return { ...reply, status: 'published' }
  if (reply.publishStartedAt && reply.status !== 'published') return { ...reply, status: 'publishing' }
  return reply
}

export function canPublish(reply) {
  return ['pending_review', 'approved', 'failed'].includes(normalizePublication(reply).status)
}
