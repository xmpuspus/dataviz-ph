// Record the explorer and place comparison from a running dataviz.ph site.
const { mkdir, mkdtemp } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { chromium } = require('playwright');

async function record(prefix, viewport, walkthrough) {
  const base = new URL(process.env.BASE_URL || 'http://localhost:8099/');
  const output = resolve(process.env.DEMO_OUT || tmpdir());
  await mkdir(output, { recursive: true });
  const session = await mkdtemp(join(output, prefix + '-'));
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({
      viewport,
      reducedMotion: 'no-preference',
      recordVideo: { dir: session, size: viewport },
    });
    const page = await context.newPage();
    const video = page.video();
    try {
      await context.route('**/_vercel/insights/script.js', route => route.fulfill({ body: '' }));
      await walkthrough(page, base);
    } finally {
      await context.close();
    }
    console.log(await video.path());
  } finally {
    await browser.close();
  }
}

async function openExplorer(page, base, hash = '') {
  const url = new URL('/', base);
  url.hash = hash;
  await page.goto(url.href, { waitUntil: 'networkidle' });
  await page.locator('#chart canvas').first().waitFor();
  await page.locator('#story-headline').waitFor();
}

async function walkthrough(page, base) {
  await openExplorer(page, base);
  await page.waitForTimeout(1000);
  await page.locator('#play-guided-story').click();
  await page.waitForFunction(() => window.__datavizph_arcBeat?.() === 'reveal');
  await page.waitForFunction(() => Number(document.querySelector('#year-display').textContent) >= 2021);
  await page.locator('#arc-skip').click();
  await page.waitForTimeout(650);

  await page.locator('#compare-places').click();
  await page.waitForLoadState('networkidle');
  await page.locator('#place').selectOption({ label: 'Cebu' });
  await page.waitForTimeout(750);
  await page.locator('#place').selectOption({ label: 'Iloilo' });
  await page.locator('#values').getByText('Iloilo', { exact: true }).waitFor();
  await page.waitForTimeout(1650);
  await page.evaluate(() => window.scrollBy({ top: 410, behavior: 'smooth' }));
  await page.locator('#values').waitFor();
  await page.waitForTimeout(1850);
}

if (require.main === module) {
  record('dataviz-demo', { width: 1200, height: 960 }, walkthrough).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}

module.exports = { openExplorer, record };
