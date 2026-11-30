import type { RequestHandler } from 'express';

/**
 * Fail-closed gate: business API calls remain unavailable until the complete
 * identity, runtime-role, authorization and tenant-isolation path is qualified.
 * Only the non-sensitive liveness endpoint is allowed through.
 */
export const createFailClosedApiGate = (): RequestHandler => (req, res, next) => {
  if (req.method === 'GET' && req.path === '/health') return next();
  return res.status(503).json({
    success: false,
    error: 'API métier indisponible : identité, runtime et isolation tenant en attente de qualification.',
  });
};
