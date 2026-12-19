import { openView } from './main-navigation.mjs';
import assert from 'node:assert/strict';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium, firefox } from '@playwright/test';
import { openSignIn } from './sign-in.mjs';

const [mode, label] = process.argv.slice(2);
const root = path.resolve('artifacts/visual-identity');
const views = ['Bubbles', 'Board', 'List'];

async function settled(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    let previous = '', stable = 0;
    const deadline = performance.now() + 15000;
    while (stable < 5 && performance.now() < deadline) {
      await new Promise(requestAnimationFrame);
      const svg = document.querySelector('task-tree-view')?.shadowRoot?.querySelector('#svg') ?? document.querySelector('svg');
      const current = `${svg?.getAttribute('viewBox')}|${svg?.querySelectorAll('text').length}`;
      stable = current === previous ? stable + 1 : 0;
      previous = current;
    }
    if (stable < 5) throw new Error('The drawing did not settle');
  });
}

async function capture(browserType) {
  const url = (await readFile('artifacts/visual-identity-url.txt', 'utf8')).trim();
  const base = new URL(url).pathname.replace(/\/$/, '');
  const browser = await browserType.launch();
  const out = path.join(root, label, browserType.name());
  await mkdir(out, { recursive: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, acceptDownloads: true, locale: 'en-US', timezoneId: 'Europe/Zurich' });
    const page = await context.newPage();
    page.setDefaultTimeout(60000);
    try { await signIn(page, url); } catch (error) {
      await page.screenshot({ path: path.join(out, 'sign-in-failure.png') }).catch(() => {});
      throw new Error(`Sign-in failed at ${page.url()}; the page is in ${path.join(out, 'sign-in-failure.png')}`, { cause: error });
    }
    await capturePage(context, page, base, out);
  } finally { await browser.close(); }
}

async function signIn(page, url) {
  const uid = page.locator('input[name="uidField"]');
  await openSignIn(page, url, uid, 30000, (attempt, problems) => console.log(`Authentik's flow scripts did not load on attempt ${attempt}: ${problems.join('; ')}`));
  await uid.fill('akadmin'); await uid.press('Enter');
  const pass = page.locator('ak-stage-password').locator('input[type="password"]');
  await pass.waitFor({ state: 'visible' }); await pass.fill('local-test-password'); await pass.press('Enter');
  await page.getByRole('button', { name: 'Load', exact: true }).waitFor({ state: 'visible' });
}

async function capturePage(context, page, base, out) {
  const source = await readFile('tests/fixtures/opensource.md', 'utf8');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Load', exact: true }).click()]);
  const loaded = page.waitForResponse(response => response.request().method() === 'POST' && new URL(response.url()).pathname === `${base}/api/load`);
  await chooser.setFiles({ name: 'opensource.md', mimeType: 'text/markdown', buffer: Buffer.from(source) });
  assert.equal((await loaded).ok(), true);
  await page.getByRole('combobox', { name: 'Project', exact: true }).locator('option:checked').filter({ hasText: 'Open Source Projects' }).waitFor({ state: 'attached' });
  const project = new URL(page.url()).searchParams.get('project');
  // A first Load creates the project and a later one merges into it with a transient notice; a reload shows both alike.
  await page.reload();
  await page.getByRole('button', { name: 'Load', exact: true }).waitFor({ state: 'visible' });
  await page.getByRole('combobox', { name: 'Project', exact: true }).locator('option:checked').filter({ hasText: 'Open Source Projects' }).waitFor({ state: 'attached' });
  for (const [kind, extension] of [['SVG', 'svg'], ['PNG', 'png'], ['HTML', 'html']]) {
    const images = page.locator('details.image-actions');
    if (await images.getAttribute('open') === null) await images.locator('summary').click();
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: `Save ${kind}`, exact: true }).click();
    await (await pending).saveAs(path.join(out, `export.${extension}`));
  }
  for (const view of views) {
    await openView(page, view);
    if (view === 'Bubbles') { await page.locator('.task-tree-host #svg circle').first().waitFor({ state: 'visible' }); await settled(page); }
    if (view === 'Board') await page.getByTestId('task-card').first().waitFor({ state: 'visible' });
    if (view === 'List') await page.locator('.list-row').first().waitFor({ state: 'visible' });
    await page.mouse.move(0, 0);
    await page.screenshot({ path: path.join(out, `${view.toLowerCase()}.png`) });
  }
  const exports = await context.newPage();
  // A browser shows a downloaded SVG picture as an image; its document never reports its embedded fonts as loaded.
  await writeFile(path.join(out, 'export-svg.html'), '<!doctype html><html><body style="margin:0"><img id="drawing" src="export.svg"></body></html>');
  await exports.goto(`file://${path.join(out, 'export-svg.html')}`);
  await exports.locator('#drawing').evaluate(image => image.decode());
  await exports.screenshot({ path: path.join(out, 'export-svg.png'), fullPage: true });
  await exports.goto(`file://${path.join(out, 'export.html')}`);
  await exports.waitForLoadState('load');
  await settled(exports);
  await exports.screenshot({ path: path.join(out, 'export-html.png'), fullPage: true });
  await writeFile(path.join(out, 'capture.json'), JSON.stringify({ url: page.url(), project, browser: context.browser().browserType().name(), at: new Date().toISOString() }, null, 2));
  await context.close();
}

async function compare() {
  const [before, after] = ['baseline', 'current'];
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const results = [];
  try {
    for (const engine of await readdir(path.join(root, before))) {
      for (const file of (await readdir(path.join(root, before, engine))).filter(name => name.endsWith('.png') || /^export\.(svg|html)$/.test(name)).sort()) {
        const [a, b] = await Promise.all([before, after].map(side => readFile(path.join(root, side, engine, file))));
        if (!file.endsWith('.png')) {
          // The embedded font family has a new name; apart from it, the downloads stay identical byte for byte.
          const family = text => text.match(/@font-face\{font-family:([^;]+);/)?.[1];
          const [left, right] = [a, b].map(String);
          assert.equal(family(right), 'TaskTree', `${engine} ${file} names no TaskTree font family`);
          const renamed = left.replaceAll(family(left), family(right)) === right;
          results.push({ engine, file, bytesEqual: a.equals(b), equalApartFromFontFamily: renamed, differentPixels: renamed ? 0 : null });
          continue;
        }
        const outcome = await page.evaluate(async ([left, right]) => {
          const decode = async data => { const image = new Image(); image.src = `data:image/png;base64,${data}`; await image.decode(); const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height; const context = canvas.getContext('2d'); context.drawImage(image, 0, 0); return { width: image.width, height: image.height, data: context.getImageData(0, 0, image.width, image.height).data }; };
          const [x, y] = [await decode(left), await decode(right)];
          if (x.width !== y.width || x.height !== y.height) return { size: [x.width, x.height, y.width, y.height], differentPixels: Math.max(x.width * x.height, y.width * y.height) };
          let different = 0;
          for (let index = 0; index < x.data.length; index += 4) if (x.data[index] !== y.data[index] || x.data[index + 1] !== y.data[index + 1] || x.data[index + 2] !== y.data[index + 2] || x.data[index + 3] !== y.data[index + 3]) different++;
          return { size: [x.width, x.height], differentPixels: different, pixels: x.width * x.height };
        }, [a.toString('base64'), b.toString('base64')]);
        results.push({ engine, file, bytesEqual: a.equals(b), ...outcome });
      }
    }
  } finally { await browser.close(); }
  await writeFile(path.join(root, 'comparison.json'), JSON.stringify(results, null, 2));
  for (const result of results) console.log(`${result.engine} ${result.file}: ${result.differentPixels} different pixels${result.bytesEqual ? ', identical bytes' : result.equalApartFromFontFamily ? ', identical bytes apart from the font family name' : ''}`);
  const failed = results.filter(result => result.differentPixels !== 0);
  assert.ok(results.length >= 2 * (views.length + 5), `Too few captures were compared: ${results.length}`);
  assert.deepEqual(failed, [], 'Every view and export must remain identical pixel for pixel');
}

if (mode === 'capture') { assert.match(label ?? '', /^(baseline|current)$/); for (const type of [chromium, firefox]) await capture(type); }
else if (mode === 'compare') await compare();
else throw new Error('Choose capture baseline, capture current or compare.');
