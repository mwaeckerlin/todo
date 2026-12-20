import { appendFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

const authFailures = new Map([
  ['The sign-in session is missing. Start sign-in again.', 'missing sign-in session'],
  ['Sign in to continue.', 'session lookup returned no active session'],
  ['The sign-in state does not match. Start sign-in again.', 'sign-in state mismatch'],
  ['The identity provider could not be reached.', 'identity provider request failed'],
  ['The identity provider refused the request.', 'identity provider request refused'],
  ['The identity provider could not complete sign-in.', 'token request failed'],
  ['The identity provider refused the authorization code.', 'authorization code refused'],
  ['The database could not complete the request. Try again.', 'database request failed'],
  ['The identity token signature, issuer, audience or expiry is invalid.', 'identity token verification failed'],
]);

/** Records only fixed route names, methods and statuses. Provider data and browser credentials stay out of the report. */
export async function withApplicationEvidence(page, appUrl, stage, output, action) {
  const app = new URL(appUrl);
  const base = app.pathname.replace(/\/+$/, '');
  const routes = new Map([
    [base, 'application'], [`${base}/`, 'application'], [`${base}/auth/login`, 'sign-in start'],
    [`${base}/auth/callback`, 'sign-in callback'], [`${base}/api/me`, 'session'],
    [`${base}/api/projects`, 'projects'], [`${base}/messages.css`, 'messages stylesheet'],
  ]);
  const routeOf = value => {
    const url = new URL(value);
    return url.origin === app.origin ? routes.get(url.pathname) : undefined;
  };
  const start = performance.now();
  const events = [];
  function record(request, result) {
    const route = routeOf(request.url());
    const method = request.method();
    if (!route || (method !== 'GET' && method !== 'POST')) return;
    if (events.length === 32) events.shift();
    events.push({ ms: Math.round(performance.now() - start), route, method, ...result });
  }
  const sent = request => record(request, { event: 'request' });
  const answered = response => record(response.request(), { event: 'response', status: response.status() });
  const failed = request => record(request, { event: 'failed' });
  page.on('request', sent);
  page.on('response', answered);
  page.on('requestfailed', failed);
  try {
    return await action();
  } catch (error) {
    // An error value from the page is never recorded verbatim, even if the application changes it.
    const location = routeOf(page.url()) ?? 'other page';
    const authError = location === 'sign-in callback' || location === 'sign-in start'
      ? await page.locator('meta[name="auth-error"]').getAttribute('content', { timeout: 500 }).catch(() => null)
      : null;
    const report = { stage, location, authFailure: authError ? authFailures.get(authError) ?? 'other sign-in error' : null, events };
    try {
      await mkdir(dirname(output), { recursive: true });
      await appendFile(output, `${JSON.stringify(report)}\n`);
    } catch {
      console.log('Could not write browser diagnostics.');
    }
    throw error;
  } finally {
    page.off('request', sent);
    page.off('response', answered);
    page.off('requestfailed', failed);
  }
}

/** Requests for Authentik's flow script chunks that failed, answered with an error status, or are still unanswered. */
export function flowScripts(page) {
  const pending = new Set(), failed = [], chunk = url => url.includes('/static/dist/');
  const sent = request => { if (chunk(request.url())) pending.add(request.url()); };
  const finished = request => { pending.delete(request.url()); };
  const broken = request => { if (chunk(request.url())) { pending.delete(request.url()); failed.push(`${request.failure()?.errorText} ${request.url()}`); } };
  const answered = response => { if (chunk(response.url()) && !response.ok()) failed.push(`HTTP ${response.status()} ${response.url()}`); };
  page.on('request', sent); page.on('requestfinished', finished); page.on('requestfailed', broken); page.on('response', answered);
  return {
    problems: () => [...failed, ...[...pending].map(url => `no answer ${url}`)],
    stop: () => { page.off('request', sent); page.off('requestfinished', finished); page.off('requestfailed', broken); page.off('response', answered); },
  };
}

/**
 * Opens `url` and waits up to `timeout` milliseconds for `ready`. A flow page whose script chunks fail or stay unanswered
 * never shows Authentik's form; only that observed failure loads the page again, at most three loads. Before each new load,
 * `retried` receives the attempt number and the failed requests, so the caller can record them in its report.
 */
export async function openSignIn(page, url, ready, timeout, retried) {
  for (let attempt = 1; ; attempt++) {
    const scripts = flowScripts(page);
    try {
      await page.goto(url, { waitUntil: 'commit' });
      await ready.waitFor({ state: 'visible', timeout });
      return;
    } catch (error) {
      const problems = scripts.problems();
      if (!problems.length) throw new Error(`Sign-in showed neither its form nor the application at ${page.url()}: ${(await page.locator('body').innerText().catch(() => '')).slice(0, 500)}`, { cause: error });
      if (attempt === 3) throw new Error(`Authentik's flow scripts did not load in three attempts: ${problems.join('; ')}`, { cause: error });
      await retried(attempt, problems);
    } finally { scripts.stop(); }
  }
}
