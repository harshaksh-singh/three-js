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

test('the ball dents the floor and rolls when steered', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.taut?.tick() > 90);

  const resting = await page.evaluate(() => ({
    player: window.taut.player(),
    under: window.taut.sample(0, 0).height,
  }));
  expect(resting.player.grounded).toBe(true);
  expect(resting.under).toBeLessThan(-0.1);

  // Steer through the debug handle so the test does not depend on the camera angle.
  await page.evaluate(() => window.taut.hold({ moveX: 1, moveZ: 0 }));
  await page.waitForFunction(() => window.taut.player().x > 2);
  await page.evaluate(() => window.taut.release());

  const moved = await page.evaluate(() => window.taut.player());
  expect(Math.abs(moved.z)).toBeLessThan(1);
});

test('the keyboard steers the ball', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.taut?.tick() > 30);

  await page.keyboard.down('KeyD');
  await page.waitForFunction(() => window.taut.player().speed > 2);
  await page.keyboard.up('KeyD');

  // The default camera looks along -z, so "right" is +x.
  const moved = await page.evaluate(() => window.taut.player());
  expect(moved.x).toBeGreaterThan(0.2);
});

test('space jumps and holding F charges a stomp', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.taut?.tick() > 90);
  const restY = (await page.evaluate(() => window.taut.player())).y;

  await page.keyboard.down('Space');
  await page.waitForFunction((from) => window.taut.player().y > from + 0.5, restY);
  await page.keyboard.up('Space');
  await page.waitForFunction(() => window.taut.player().grounded);

  await page.keyboard.down('KeyF');
  await page.waitForFunction(() => window.taut.player().charge > 0.5);
  await page.keyboard.up('KeyF');

  // The release empties the charge and drives the ball down into the membrane.
  await page.waitForFunction((from) => {
    const player = window.taut.player();
    return player.charge === 0 && player.y < from - 0.4;
  }, restY);
});

test('a full stomp breaks a Roller that is close by', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.taut?.tick() > 60);

  await page.evaluate(() => window.taut.spawnRoller(3, 0));
  const armedAt = (await page.evaluate(() => window.taut.tick())) + 200;
  await page.waitForFunction((tick) => window.taut.tick() > tick, armedAt);
  expect((await page.evaluate(() => window.taut.rollers())).length).toBeGreaterThan(0);

  await page.keyboard.down('KeyF');
  await page.waitForFunction(() => window.taut.player().charge === 1);
  await page.keyboard.up('KeyF');

  await page.waitForFunction(() => window.taut.score().shattered > 0);
  await expect(page.locator('#stat-broken')).not.toHaveText('0');
});
