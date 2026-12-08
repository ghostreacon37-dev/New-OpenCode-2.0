// flows.js - Step orchestration for HumanBrowserBot
// MODIFIED: Added Step 0 to click the tinyurl link on the X post before running the shortener flow
const { humanClick, humanScroll, humanMicroActions, humanHover, humanTextSelection } = require('./humanActions');
const { sleep, rand } = require('./utils');
const cfg = require('../config');

// X post URL and the link to click inside it
const X_POST_URL = 'https://x.com/learnblogonline/status/2130370341562405035';
const X_LINK_TARGET = 'tinyurl.com';

async function runTabFlow({ page, cfg: passedCfg, run, tabIndex, browser }) {
  const started = Date.now();
  const cfg = passedCfg || require('../config');

  // STEP 0: Open X post and click the tinyurl link
  let shortenerPage = null;
  try {
    console.log('  [STEP 0] Opening X post...');
    await page.goto(X_POST_URL, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch((err) => {
      if (cfg.debug) console.log('tab[' + tabIndex + '] X goto failed: ' + (err && err.message));
    });
    await page.waitForSelector("article[data-testid='tweet']", { timeout: 20000 }).catch(() => {});
    await sleep(3000); // let X's JS finish rendering

    console.log('  [STEP 0] Looking for tinyurl link in tweet...');
    let linkFound = false;
    for (let attempt = 1; attempt <= 3 && !linkFound; attempt++) {
      try {
        const tweet = await page.$("article[data-testid='tweet']");
        let linkHandle = null;
        if (tweet) {
          linkHandle = await findLinkByHrefOrText(tweet, X_LINK_TARGET);
        }
        if (!linkHandle) {
          linkHandle = await findLinkByHrefOrText(page, X_LINK_TARGET);
        }

        if (linkHandle) {
          console.log('  [STEP 0] Found tinyurl link! Clicking...');
          const [newPage] = await Promise.all([
            new Promise((resolve) => {
              browser.once('targetcreated', async (target) => {
                const p = await target.page();
                resolve(p);
              });
              setTimeout(() => resolve(null), 10000);
            }),
            humanClick(page, linkHandle, { debug: cfg.debug }),
          ]);

          if (newPage) {
            shortenerPage = newPage;
            await shortenerPage.waitForLoadState('domcontentloaded', { timeout: 30000 }).catch(() => {});
            console.log('  [STEP 0] Link clicked! New tab opened: ' + shortenerPage.url());
            linkFound = true;
          } else {
            console.log('  [STEP 0] New tab did not open, navigating directly...');
            const href = await linkHandle.evaluate((el) => el.href).catch(() => null);
            if (href) {
              shortenerPage = await browser.newPage();
              await shortenerPage.goto(href, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
              console.log('  [STEP 0] Navigated to: ' + shortenerPage.url());
              linkFound = true;
            }
          }
        } else {
          console.log('  [STEP 0] Link not found (attempt ' + attempt + '), X may show login wall. Waiting...');
          await sleep(5000);
        }
      } catch (e) {
        if (cfg.debug) console.log('  step-0 error:', e && (e.message || e));
        await sleep(3000);
      }
    }

    if (!linkFound || !shortenerPage) {
      console.log('  [STEP 0] Could not click tinyurl link. X may require login.');
      await page.screenshot({ path: 'screenshot_step0_' + Date.now() + '.png' }).catch(() => {});
      return { tab: tabIndex, success: false, step: 0 };
    }

    page = shortenerPage;
    await sleep(3000);

  } catch (e) {
    if (cfg.debug) console.log('  step-0 fatal error:', e && (e.message || e));
    return { tab: tabIndex, success: false, step: 0, error: e && e.message };
  }

  // STEP 1: Wait and click Open
  try {
    console.log('  [STEP 1] On shortener page. Waiting before scanning for Open button...');
    await sleep(5000);
    const wait1 = cfg.randMinMax(cfg.step1WaitBeforeOpen.min, cfg.step1WaitBeforeOpen.max);
    if (cfg.debug) console.log('  step-1 wait ~' + Math.round(wait1 / 1000) + 's before Open');
    await humanMicroActions(page, wait1, { debug: cfg.debug });
    console.log('  [STEP 1] Scanning page for Open button...');
    const openButton = await findOpenButton(page, cfg.debug);
    if (!openButton) {
      console.log('  [STEP 1] No Open button found');
      try {
        await page.screenshot({ path: 'screenshot_step1_' + Date.now() + '.png' });
      } catch (e) {}
      return { tab: tabIndex, success: false, step: 1 };
    }
    console.log('  [STEP 1] Found Open button! Clicking...');
    const clicked = await humanClick(page, openButton, { debug: cfg.debug });
    if (!clicked) {
      console.log('  [STEP 1] Failed to click Open button');
      return { tab: tabIndex, success: false, step: 1 };
    }
    console.log('  [STEP 1] Open button CLICKED!');

    const wait2 = cfg.randMinMax(cfg.step2WaitAfterOpen.min, cfg.step2WaitAfterOpen.max);
    await humanMicroActions(page, wait2, { debug: cfg.debug });
    await sleep(3000);

    const nextButton = await findNextButton(page, cfg.debug);
    if (nextButton) {
      console.log('  [STEP 2] Found Next button! Clicking...');
      await humanClick(page, nextButton, { debug: cfg.debug });
      console.log('  [STEP 2] Next button CLICKED!');
    }

    const scrollDownAppears = await checkScrollDown(page, cfg.debug);
    if (scrollDownAppears) {
      console.log('  [STEP 2] Scroll Down appeared! Scrolling...');
      await humanScroll(page, { maxBursts: 3, maxViewports: 1 });
      console.log('  [STEP 2] Scrolled down!');
    }

    const wait3 = cfg.randMinMax(cfg.step2ScrollWait.min, cfg.step2ScrollWait.max);
    await sleep(wait3);
  } catch (e) {
    if (cfg.debug) console.log('  step-1/2 error:', e && (e.message || e));
    return { tab: tabIndex, success: false, step: 1, error: e && e.message };
  }

  console.log('  [PAUSE] Resting between Step 2 and Step 3...');
  await humanMicroActions(page, cfg.randMinMax(5000, 10000), { debug: cfg.debug });

  // STEP 3: Click Open, reload, probability check
  try {
    const openButton2 = await findOpenButton(page, cfg.debug);
    if (openButton2) {
      console.log('  [STEP 3] Found Open button again! Clicking...');
      await humanClick(page, openButton2, { debug: cfg.debug });
      console.log('  [STEP 3] Open button CLICKED!');
    }
    console.log('  [STEP 3] Reloading page...');
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {});
    await sleep(5000);
    const probCheck = cfg.checkProbability(cfg.step3Probability);
    console.log('  [STEP 3] Probability check: ' + cfg.step3Probability + '% -> ' + (probCheck ? 'PASSED' : 'FAILED'));
    if (probCheck) {
      await humanScroll(page, { maxBursts: rand(2, 5), maxViewports: 2 });
      console.log('  [STEP 3] Scrolled for humanize!');
    }
    const wait4 = cfg.randMinMax(cfg.step3WaitAfterClick.min, cfg.step3WaitAfterClick.max);
    await sleep(wait4);
  } catch (e) {
    if (cfg.debug) console.log('  step-3 error:', e && (e.message || e));
  }

  console.log('  [PAUSE] Resting between Step 3 and Step 4...');
  await humanMicroActions(page, cfg.randMinMax(3000, 8000), { debug: cfg.debug });

  // STEP 4: Click Continue
  try {
    await sleep(2000);
    const continueButton = await findContinueButton(page, cfg.debug);
    if (continueButton) {
      console.log('  [STEP 4] Found Continue button! Clicking...');
      await humanClick(page, continueButton, { debug: cfg.debug });
      console.log('  [STEP 4] Continue button CLICKED!');
    }
    const wait5 = cfg.randMinMax(cfg.step4WaitAfterContinue.min, cfg.step4WaitAfterContinue.max);
    await sleep(wait5);
  } catch (e) {
    if (cfg.debug) console.log('  step-4 error:', e && (e.message || e));
  }

  console.log('  [PAUSE] Resting between Step 4 and Step 5...');
  await humanMicroActions(page, cfg.randMinMax(3000, 7000), { debug: cfg.debug });

  // STEP 5: Click Go to Link
  try {
    await sleep(2000);
    const goToLinkButton = await findGoToLinkButton(page, cfg.debug);
    if (goToLinkButton) {
      console.log('  [STEP 5] Found Go to Link button! Clicking...');
      await humanClick(page, goToLinkButton, { debug: cfg.debug });
      console.log('  [STEP 5] Go to Link button CLICKED!');
    }
    const wait6 = cfg.randMinMax(cfg.step5WaitAfterGoToLink.min, cfg.step5WaitAfterGoToLink.max);
    await sleep(wait6);
  } catch (e) {
    if (cfg.debug) console.log('  step-5 error:', e && (e.message || e));
  }

  console.log('  [PAUSE] Resting between Step 5 and Step 6...');
  await humanMicroActions(page, cfg.randMinMax(3000, 8000), { debug: cfg.debug });

  // STEP 6: Click Open Link + browse
  try {
    await sleep(2000);
    const openLinkButton = await findOpenLinkButton(page, cfg.debug);
    if (openLinkButton) {
      console.log('  [STEP 6] Found Open Link button! Clicking...');
      await humanClick(page, openLinkButton, { debug: cfg.debug });
      console.log('  [STEP 6] Open Link button CLICKED!');
    }
    const browseDuration = cfg.randMinMax(3000, 15000);
    await humanMicroActions(page, browseDuration, { debug: cfg.debug });
  } catch (e) {
    if (cfg.debug) console.log('  step-6 error:', e && (e.message || e));
  }

  const finalUrl = await page.url().catch(() => 'N/A');
  console.log('  [DONE] Final URL: ' + finalUrl);
  return { tab: tabIndex, success: true, step: 6, finalUrl: finalUrl };
}

// Find an anchor whose href OR visible text contains the needle
// (needed because X wraps links as t.co redirects — href won't contain 'tinyurl.com',
//  only the displayed text does)
async function findLinkByHrefOrText(root, needle) {
  try {
    const anchors = await root.$$('a').catch(() => []);
    for (const a of anchors) {
      const href = await a.evaluate((el) => el.href || '').catch(() => '');
      const text = await a.evaluate((el) => el.textContent || '').catch(() => '');
      if (href.includes(needle) || text.includes(needle)) {
        const box = await a.boundingBox().catch(() => null);
        if (box && box.width > 5 && box.height > 5) return a;
      }
    }
  } catch (e) {}
  return null;
}

async function findOpenButton(page, debug) {
  try {
    const buttonHandle = await page.evaluateHandle(() => {
      const allButtons = document.querySelectorAll('button');
      const openButtons = [...allButtons].filter((button) =>
        button.textContent.trim().toLowerCase() === 'open'
      );
      return openButtons.length > 0 ? openButtons[0] : null;
    }).catch(() => null);

    if (!buttonHandle) {
      const buttons = await page.$$('button').catch(() => []);
      for (const btn of buttons) {
        try {
          const text = await btn.evaluate((node) => node.innerText || node.textContent || '').catch(() => '');
          const lowerText = text.toLowerCase().trim();
          if (lowerText === 'open' || lowerText.includes('open')) {
            const box = await btn.boundingBox();
            if (box && box.width > 10 && box.height > 5) { return btn; }
          }
        } catch (_) {}
      }
      return null;
    }
    const element = buttonHandle.asElement();
    if (!element) return null;
    const box = await element.boundingBox().catch(() => null);
    if (!box || box.width < 10 || box.height < 5) return null;
    return element;
  } catch (e) {
    return null;
  }
}

async function findNextButton(page, debug) {
  try {
    const buttons = await page.$$('button').catch(() => []);
    for (const btn of buttons) {
      try {
        const text = await btn.evaluate((node) => node.innerText || node.textContent || '').catch(() => '');
        if (text.toLowerCase().trim().includes('next')) {
          const box = await btn.boundingBox();
          if (box && box.width > 10 && box.height > 5) return btn;
        }
      } catch (_) {}
    }
    const links = await page.$$('a').catch(() => []);
    for (const link of links) {
      try {
        const text = await link.evaluate((node) => node.innerText || node.textContent || '').catch(() => '');
        if (text.toLowerCase().trim().includes('next')) {
          const box = await link.boundingBox();
          if (box && box.width > 10 && box.height > 5) return link;
        }
      } catch (_) {}
    }
    return null;
  } catch (e) { return null; }
}

async function checkScrollDown(page, debug) {
  try {
    const elements = await page.$$('div, span, p, a, button').catch(() => []);
    for (const el of elements) {
      try {
        const text = await el.evaluate((node) => node.innerText || node.textContent || '').catch(() => '');
        if (text.toLowerCase().includes('scroll')) {
          const box = await el.boundingBox();
          if (box && box.width > 50 && box.height > 5) return true;
        }
      } catch (_) {}
    }
    return false;
  } catch (e) { return false; }
}

async function findContinueButton(page, debug) {
  try {
    const buttons = await page.$$('button').catch(() => []);
    for (const btn of buttons) {
      try {
        const text = await btn.evaluate((node) => node.innerText || node.textContent || '').catch(() => '');
        if (text.toLowerCase().trim().includes('continue')) {
          const box = await btn.boundingBox();
          if (box && box.width > 10 && box.height > 5) return btn;
        }
      } catch (_) {}
    }
    const links = await page.$$('a').catch(() => []);
    for (const link of links) {
      try {
        const text = await link.evaluate((node) => node.innerText || node.textContent || '').catch(() => '');
        if (text.toLowerCase().trim().includes('continue')) {
          const box = await link.boundingBox();
          if (box && box.width > 10 && box.height > 5) return link;
        }
      } catch (_) {}
    }
    return null;
  } catch (e) { return null; }
}

async function findGoToLinkButton(page, debug) {
  try {
    const buttons = await page.$$('button').catch(() => []);
    for (const btn of buttons) {
      try {
        const text = await btn.evaluate((node) => node.innerText || node.textContent || '').catch(() => '');
        const lower = text.toLowerCase().trim();
        if (lower.includes('go to link') || lower.includes('goto') || lower.includes('visit')) {
          const box = await btn.boundingBox();
          if (box && box.width > 10 && box.height > 5) return btn;
        }
      } catch (_) {}
    }
    const links = await page.$$('a').catch(() => []);
    for (const link of links) {
      try {
        const text = await link.evaluate((node) => node.innerText || node.textContent || '').catch(() => '');
        const lower = text.toLowerCase().trim();
        if (lower.includes('go to link') || lower.includes('goto') || lower.includes('visit')) {
          const box = await link.boundingBox();
          if (box && box.width > 10 && box.height > 5) return link;
        }
      } catch (_) {}
    }
    return null;
  } catch (e) { return null; }
}

async function findOpenLinkButton(page, debug) {
  try {
    const buttons = await page.$$('button').catch(() => []);
    for (const btn of buttons) {
      try {
        const text = await btn.evaluate((node) => node.innerText || node.textContent || '').catch(() => '');
        const lower = text.toLowerCase().trim();
        if (lower.includes('open link') || lower === 'open') {
          const box = await btn.boundingBox();
          if (box && box.width > 10 && box.height > 5) return btn;
        }
      } catch (_) {}
    }
    const links = await page.$$('a').catch(() => []);
    for (const link of links) {
      try {
        const text = await link.evaluate((node) => node.innerText || node.textContent || '').catch(() => '');
        const lower = text.toLowerCase().trim();
        if (lower.includes('open link') || lower === 'open') {
          const box = await link.boundingBox();
          if (box && box.width > 10 && box.height > 5) return link;
        }
      } catch (_) {}
    }
    return null;
  } catch (e) { return null; }
}

module.exports = { runTabFlow };
