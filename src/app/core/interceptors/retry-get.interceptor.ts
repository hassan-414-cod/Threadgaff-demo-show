import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { retry, throwError, timer } from 'rxjs';

/** A dropped connection or a briefly unavailable server: worth asking again. */
function isTransient(err: unknown): boolean {
  const status = (err as HttpErrorResponse)?.status;
  return status === 0 || status === 502 || status === 503 || status === 504;
}

/**
 * Reads (GET) are safe to repeat. There is no time limit: a slow answer (a big product can take
 * the server 20–30 s) is simply waited for. Only a real failure — the connection dropped or the
 * server answered 502/503/504 — is tried again (up to 3 attempts) before "Failed to load …" shows.
 * Writes are never repeated.
 */
export const retryGetInterceptor: HttpInterceptorFn = (req, next) => {
  if (req.method !== 'GET' || req.url.includes('/auth/')) return next(req);
  return next(req).pipe(
    retry({
      count: 2,
      // a busy server needs a moment to recover: wait 3 s, then 6 s
      delay: (err, attempt) => (isTransient(err) ? timer(3000 * attempt) : throwError(() => err)),
    }),
  );
};
