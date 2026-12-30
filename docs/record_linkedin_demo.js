// Record a square or landscape excerpt using the explorer's labeled presets.
const { openExplorer, record } = require('./record_demo');

const mode = process.env.DEMO_MODE || 'square';
const sizes = {
  square: { width: 1000, height: 1000 },
  landscape: { width: 1280, height: 720 },
};

async function walkthrough(page, base) {
  await openExplorer(page, base, 'story=spend-vs-poverty&year=2018');
  await page.addStyleTag({ content: `
    main { grid-template-columns: minmax(0, 1fr); }
    #controls, #mobile-control-shell { display: none !important; }
    #title-strip h1 { font-size: 29px; }
    #title-strip { padding-block: 0.5rem; }
    #chart { height: ${mode === 'square' ? 515 : 325}px; }
    #story-detail { padding-bottom: 0; }
    #story-finding { margin-block: 0; max-width: none; }
  ` });
  await page.waitForTimeout(1000);
  await page.locator('#big-play').click();
  await page.waitForFunction(() => Number(document.querySelector('#year-display').textContent) >= 2023);
  await page.locator('#big-play').click();
  await page.waitForTimeout(800);

  for (const story of ['gdp-vs-poverty', 'inflation-vs-poverty']) {
    await page.locator(`#story-switcher button[data-story-id="${story}"]`).click();
    await page.waitForTimeout(2500);
  }
}

if (Object.hasOwn(sizes, mode)) {
  record(`dataviz-${mode}`, sizes[mode], walkthrough).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
} else {
  console.error('Set DEMO_MODE to square or landscape.');
  process.exitCode = 1;
}
