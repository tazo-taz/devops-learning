import type { NextFunction, Request, Response } from 'express';

// probes call these every few seconds: logging them would hide the real requests
const QUIET = new Set(['/health', '/live']);

// one JSON line on stdout per finished request (= what `kubectl logs` shows)
export function requestLogger(req: Request, res: Response, next: NextFunction) {
  const start = Date.now();
  const path = req.path;
  res.on('finish', () => {
    if (QUIET.has(path) && res.statusCode < 400) return;
    console.log(
      JSON.stringify({
        level: res.statusCode >= 500 ? 'error' : 'info',
        msg: 'request',
        method: req.method,
        path,
        status: res.statusCode,
        ms: Date.now() - start,
      }),
    );
  });
  next();
}
