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
      await page.goto(url);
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
