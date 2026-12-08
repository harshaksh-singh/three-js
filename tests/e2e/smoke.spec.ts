import { expect, test } from '@playwright/test';

test('the test bench boots and the simulation responds to a stomp', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });

  await page.goto('/');
  await expect(page.locator('#stage')).toBeVisible();
  await expect(page.locator('.title h1')).toHaveText('TAUT');

  // The simulation is running if ticks keep coming.
  await page.waitForFunction(() => window.taut?.tick() > 10);

  const energy = await page.evaluate(() => {
    const before = window.taut.energy();
    const landed = window.taut.stomp(4, -3, 300, 1.5);
    return { before, after: window.taut.energy(), landed };
  });
  expect(energy.landed).toBe(true);
  expect(energy.after).toBeGreaterThan(energy.before + 100);

  // Half a second later the wave has spread: the surface 4 m away has moved.
  const startTick = await page.evaluate(() => window.taut.tick());
  await page.waitForFunction((from) => window.taut.tick() >= from + 60, startTick);
  const nearby = await page.evaluate(() => window.taut.sample(8, -3));
  expect(Math.abs(nearby.height) + Math.abs(nearby.velocity)).toBeGreaterThan(0.01);

  expect(problems).toEqual([]);
});

test('the field inspector opens and reports solver values', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.taut?.tick() > 10);

  const inspector = page.locator('.inspector');
  await expect(inspector).toBeHidden();

  await page.keyboard.press('F2');
  await expect(inspector).toBeVisible();
  await expect(inspector.locator('header')).toContainText('HEIGHT');
  await expect(inspector.locator('pre')).toContainText('courant');

  await page.keyboard.press('Tab');
  await expect(inspector.locator('header')).toContainText('VELOCITY');
});
