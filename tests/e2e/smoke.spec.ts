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

  // A Roller can neither ram nor break for a moment after it drops in. Charge
  // through that moment and let go just as it ends.
  await page.evaluate(() => window.taut.spawn('roller', 3, 0));
  const settledAt = (await page.evaluate(() => window.taut.tick())) + 200;
  await page.keyboard.down('KeyF');
  await page.waitForFunction((tick) => window.taut.tick() > tick, settledAt);
  expect((await page.evaluate(() => window.taut.player())).charge).toBe(1);
  await page.keyboard.up('KeyF');

  await page.waitForFunction(() => window.taut.score().shattered > 0);
  await expect(page.locator('#stat-broken')).not.toHaveText('0');
});

test('the start screen explains the game and Enter begins round one', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.taut?.tick() > 10);

  const screen = page.locator('#screen');
  await expect(screen).toBeVisible();
  await expect(screen).toContainText('Press Enter to start');
  expect((await page.evaluate(() => window.taut.game())).phase).toBe('ready');

  await page.keyboard.press('Enter');
  await expect(screen).toBeHidden();
  await expect(page.locator('#round')).toContainText('Round 1 / 20');
  await expect(page.locator('#lives i')).toHaveCount(3);

  // The round's first enemy arrives after the intro.
  await page.waitForFunction(() => window.taut.enemies().length > 0);
  expect((await page.evaluate(() => window.taut.game())).phase).toBe('fight');
});

test('falling off three times ends the game, and Enter starts another', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.taut?.tick() > 10);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.taut.game().phase === 'fight');

  // Roll straight off the edge until the lives run out.
  await page.evaluate(() => window.taut.hold({ moveX: 1, moveZ: 0 }));
  await page.waitForFunction(() => window.taut.game().phase === 'lost', null, { timeout: 55_000 });
  await page.evaluate(() => window.taut.release());

  await expect(page.locator('#screen')).toContainText('Knocked out');
  expect((await page.evaluate(() => window.taut.game())).lives).toBe(0);

  await page.keyboard.press('Enter');
  await expect(page.locator('#screen')).toBeHidden();
  const game = await page.evaluate(() => window.taut.game());
  expect(game.lives).toBe(3);
  expect(game.round).toBe(1);
});

test('P pauses with a notice, and P again resumes', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.taut?.tick() > 10);
  await page.keyboard.press('Enter');

  const notice = page.locator('#paused');
  await expect(notice).toBeHidden();

  await page.keyboard.press('KeyP');
  await expect(notice).toBeVisible();
  await expect(notice).toContainText('Paused');
  await expect(notice).toContainText('Press P to resume');

  // Nothing moves while paused.
  const frozen = await page.evaluate(() => window.taut.tick());
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.taut.tick())).toBe(frozen);

  await page.keyboard.press('KeyP');
  await expect(notice).toBeHidden();
  await page.waitForFunction((tick) => window.taut.tick() > tick, frozen);
});

test('difficulty is chosen on the start screen', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.taut?.tick() > 10);
  await expect(page.locator('#difficulty .chosen')).toHaveText(/Normal/);

  await page.keyboard.press('Digit1');
  await expect(page.locator('#difficulty .chosen')).toHaveText(/Easy/);
  expect((await page.evaluate(() => window.taut.game())).difficulty).toBe('easy');

  await page.keyboard.press('Enter');
  await expect(page.locator('#lives i')).toHaveCount(5);

  // Once a game is running the choice is locked.
  await page.keyboard.press('Digit3');
  expect((await page.evaluate(() => window.taut.game())).difficulty).toBe('easy');
});

test('a boss shows its name and plates', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.taut?.tick() > 10);
  await page.keyboard.press('Enter');
  await expect(page.locator('#boss')).toBeHidden();

  await page.evaluate(() => window.taut.spawn('warden', 7, 0));
  await expect(page.locator('#boss')).toBeVisible();
  await expect(page.locator('#boss-name')).toHaveText('The Warden');
  await expect(page.locator('#boss-plates i')).toHaveCount(6);
  expect((await page.evaluate(() => window.taut.game())).bossPlates).toBe(6);
});

test('sound starts on the first key press and follows the game', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.taut?.tick() > 10);

  // Nothing may play before the player has pressed something.
  expect((await page.evaluate(() => window.taut.audio())).running).toBe(false);

  await page.keyboard.press('KeyM');
  await page.keyboard.press('KeyM');
  await page.waitForFunction(() => window.taut.audio().running);
  expect((await page.evaluate(() => window.taut.audio())).mood).toBe('menu');

  // The music is being scheduled.
  const before = (await page.evaluate(() => window.taut.audio())).steps;
  await page.waitForFunction((steps) => window.taut.audio().steps > steps + 4, before);

  // Starting a game changes the music and announces the round.
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.taut.audio().mood === 'fight');
  expect((await page.evaluate(() => window.taut.audio())).played.round).toBe(1);

  // A stomp is heard.
  await page.keyboard.down('KeyF');
  await page.waitForFunction(() => window.taut.player().charge > 0.4);
  await page.keyboard.up('KeyF');
  await page.waitForFunction(() => (window.taut.audio().played.slam ?? 0) > 0);

  // And it really comes out: there is signal, and it is nowhere near clipping.
  await page.waitForFunction(() => window.taut.audio().peak > 0.05);
  expect((await page.evaluate(() => window.taut.audio())).peak).toBeLessThan(0.95);
});

test('a quick tap of the jump key is not missed', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.taut?.tick() > 60);
  const restY = (await page.evaluate(() => window.taut.player())).y;

  // Pressed and released at once, faster than one frame.
  await page.keyboard.press('Space');
  await page.waitForFunction((from) => window.taut.player().y > from + 0.5, restY);
});

test('M switches sound off and on, and the choice is shown', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.taut?.tick() > 10);
  await expect(page.locator('#sound')).toHaveText('Sound on');

  await page.keyboard.press('KeyM');
  await expect(page.locator('#sound')).toHaveText('Sound off');
  expect((await page.evaluate(() => window.taut.audio())).muted).toBe(true);

  // The choice is remembered when the page is loaded again.
  await page.reload();
  await page.waitForFunction(() => window.taut?.tick() > 10);
  await expect(page.locator('#sound')).toHaveText('Sound off');

  await page.keyboard.press('KeyM');
  await expect(page.locator('#sound')).toHaveText('Sound on');
});
