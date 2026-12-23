import type { NextFunction, Request, Response } from 'express';

// one JSON line on STDOUT per finished request.
// stdout = what `docker logs` and the log agent (Alloy -> Loki) can see; JSON = easy to filter by field.
export function requestLogger(req: Request, res: Response, next: NextFunction) {
  const start = Date.now();
  res.on('finish', () => {
    if (req.path === '/metrics') return; // Prometheus scrapes every 15s: pure noise
    const line = {
      level: res.statusCode >= 500 ? 'error' : 'info',
      msg: 'request',
      method: req.method,
      path: req.path,
      status: res.statusCode,
      ms: Date.now() - start,
    };
    console.log(JSON.stringify(line));
  });
  next();
}
