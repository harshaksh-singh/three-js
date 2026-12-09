import { expect, test } from '@playwright/test';

test('the test bench boots and the simulation responds to a stomp', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });

  await page.goto('/');
  await expect(page.locator('#stage')).toBeVisible();
  await expect(page.locator('.title h1')).toHaveText('SLAMWAVE');

  // The simulation is running if ticks keep coming.
  await page.waitForFunction(() => window.slamwave?.tick() > 10);

  const energy = await page.evaluate(() => {
    const before = window.slamwave.energy();
    const landed = window.slamwave.stomp(4, -3, 300, 1.5);
    return { before, after: window.slamwave.energy(), landed };
  });
  expect(energy.landed).toBe(true);
  expect(energy.after).toBeGreaterThan(energy.before + 100);

  // Half a second later the wave has spread: the surface 4 m away has moved.
  const startTick = await page.evaluate(() => window.slamwave.tick());
  await page.waitForFunction((from) => window.slamwave.tick() >= from + 60, startTick);
  const nearby = await page.evaluate(() => window.slamwave.sample(8, -3));
  expect(Math.abs(nearby.height) + Math.abs(nearby.velocity)).toBeGreaterThan(0.01);

  expect(problems).toEqual([]);
});

test('the field inspector opens and reports solver values', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.slamwave?.tick() > 10);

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
  await page.waitForFunction(() => window.slamwave?.tick() > 90);

  const resting = await page.evaluate(() => ({
    player: window.slamwave.player(),
    under: window.slamwave.sample(0, 0).height,
  }));
  expect(resting.player.grounded).toBe(true);
  expect(resting.under).toBeLessThan(-0.1);

  // Steer through the debug handle so the test does not depend on the camera angle.
  await page.evaluate(() => window.slamwave.hold({ moveX: 1, moveZ: 0 }));
  await page.waitForFunction(() => window.slamwave.player().x > 2);
  await page.evaluate(() => window.slamwave.release());

  const moved = await page.evaluate(() => window.slamwave.player());
  expect(Math.abs(moved.z)).toBeLessThan(1);
});

test('the keyboard steers the ball', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.slamwave?.tick() > 30);

  await page.keyboard.down('KeyD');
  await page.waitForFunction(() => window.slamwave.player().speed > 2);
  await page.keyboard.up('KeyD');

  // The default camera looks along -z, so "right" is +x.
  const moved = await page.evaluate(() => window.slamwave.player());
  expect(moved.x).toBeGreaterThan(0.2);
});

test('space jumps and holding F charges a stomp', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.slamwave?.tick() > 90);
  const restY = (await page.evaluate(() => window.slamwave.player())).y;

  await page.keyboard.down('Space');
  await page.waitForFunction((from) => window.slamwave.player().y > from + 0.5, restY);
  await page.keyboard.up('Space');
  await page.waitForFunction(() => window.slamwave.player().grounded);

  await page.keyboard.down('KeyF');
  await page.waitForFunction(() => window.slamwave.player().charge > 0.5);
  await page.keyboard.up('KeyF');

  // The release empties the charge and drives the ball down into the membrane.
  await page.waitForFunction((from) => {
    const player = window.slamwave.player();
    return player.charge === 0 && player.y < from - 0.4;
  }, restY);
});

test('a full stomp breaks a Roller that is close by', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.slamwave?.tick() > 60);

  // A Roller can neither ram nor break for a moment after it drops in. Charge
  // through that moment and let go just as it ends.
  await page.evaluate(() => window.slamwave.spawn('roller', 3, 0));
  const settledAt = (await page.evaluate(() => window.slamwave.tick())) + 200;
  await page.keyboard.down('KeyF');
  await page.waitForFunction((tick) => window.slamwave.tick() > tick, settledAt);
  expect((await page.evaluate(() => window.slamwave.player())).charge).toBe(1);
  await page.keyboard.up('KeyF');

  await page.waitForFunction(() => window.slamwave.score().shattered > 0);
  await expect(page.locator('#stat-broken')).not.toHaveText('0');
});

test('the start screen explains the game and Enter begins round one', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.slamwave?.tick() > 10);

  const screen = page.locator('#screen');
  await expect(screen).toBeVisible();
  await expect(screen).toContainText('Press Enter to start');
  expect((await page.evaluate(() => window.slamwave.game())).phase).toBe('ready');

  await page.keyboard.press('Enter');
  await expect(screen).toBeHidden();
  await expect(page.locator('#round')).toContainText('Round 1 / 20');
  await expect(page.locator('#lives i')).toHaveCount(3);

  // The round's first enemy arrives after the intro.
  await page.waitForFunction(() => window.slamwave.enemies().length > 0);
  expect((await page.evaluate(() => window.slamwave.game())).phase).toBe('fight');
});

test('falling off three times ends the game, and Enter starts another', async ({ page }) => {
  // Three falls and respawns take a while when every frame is rendered in software.
  test.setTimeout(150_000);
  await page.goto('/');
  await page.waitForFunction(() => window.slamwave?.tick() > 10);
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.slamwave.game().phase === 'fight');

  // Roll straight off the edge until the lives run out.
  await page.evaluate(() => window.slamwave.hold({ moveX: 1, moveZ: 0 }));
  await page.waitForFunction(() => window.slamwave.game().phase === 'lost', null, {
    timeout: 140_000,
  });
  await page.evaluate(() => window.slamwave.release());

  await expect(page.locator('#screen')).toContainText('Knocked out');
  expect((await page.evaluate(() => window.slamwave.game())).lives).toBe(0);

  await page.keyboard.press('Enter');
  await expect(page.locator('#screen')).toBeHidden();
  const game = await page.evaluate(() => window.slamwave.game());
  expect(game.lives).toBe(3);
  expect(game.round).toBe(1);
});

test('P pauses with a notice, and P again resumes', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.slamwave?.tick() > 10);
  await page.keyboard.press('Enter');

  const notice = page.locator('#paused');
  await expect(notice).toBeHidden();

  await page.keyboard.press('KeyP');
  await expect(notice).toBeVisible();
  await expect(notice).toContainText('Paused');
  await expect(notice).toContainText('Press P to resume');

  // Nothing moves while paused.
  const frozen = await page.evaluate(() => window.slamwave.tick());
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.slamwave.tick())).toBe(frozen);

  await page.keyboard.press('KeyP');
  await expect(notice).toBeHidden();
  await page.waitForFunction((tick) => window.slamwave.tick() > tick, frozen);
});

test('difficulty is chosen on the start screen', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.slamwave?.tick() > 10);
  await expect(page.locator('#difficulty .chosen')).toHaveText(/Normal/);

  await page.keyboard.press('Digit1');
  await expect(page.locator('#difficulty .chosen')).toHaveText(/Easy/);
  expect((await page.evaluate(() => window.slamwave.game())).difficulty).toBe('easy');

  await page.keyboard.press('Enter');
  await expect(page.locator('#lives i')).toHaveCount(5);

  // Once a game is running the choice is locked.
  await page.keyboard.press('Digit3');
  expect((await page.evaluate(() => window.slamwave.game())).difficulty).toBe('easy');
});

test('a boss shows its name and plates', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.slamwave?.tick() > 10);
  await page.keyboard.press('Enter');
  await expect(page.locator('#boss')).toBeHidden();

  await page.evaluate(() => window.slamwave.spawn('warden', 7, 0));
  await expect(page.locator('#boss')).toBeVisible();
  await expect(page.locator('#boss-name')).toHaveText('The Warden');
  await expect(page.locator('#boss-plates i')).toHaveCount(6);
  expect((await page.evaluate(() => window.slamwave.game())).bossPlates).toBe(6);
});

test('sound starts on the first key press and follows the game', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.slamwave?.tick() > 10);

  // Nothing may play before the player has pressed something.
  expect((await page.evaluate(() => window.slamwave.audio())).running).toBe(false);

  await page.keyboard.press('KeyM');
  await page.keyboard.press('KeyM');
  await page.waitForFunction(() => window.slamwave.audio().running);
  expect((await page.evaluate(() => window.slamwave.audio())).mood).toBe('menu');

  // The music is being scheduled.
  const before = (await page.evaluate(() => window.slamwave.audio())).steps;
  await page.waitForFunction((steps) => window.slamwave.audio().steps > steps + 4, before);

  // Starting a game changes the music and announces the round.
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.slamwave.audio().mood === 'fight');
  expect((await page.evaluate(() => window.slamwave.audio())).played.round).toBe(1);

  // A stomp is heard.
  await page.keyboard.down('KeyF');
  await page.waitForFunction(() => window.slamwave.player().charge > 0.4);
  await page.keyboard.up('KeyF');
  await page.waitForFunction(() => (window.slamwave.audio().played.slam ?? 0) > 0);

  // And it really comes out: there is signal, and it is nowhere near clipping.
  await page.waitForFunction(() => window.slamwave.audio().peak > 0.05);
  expect((await page.evaluate(() => window.slamwave.audio())).peak).toBeLessThan(0.95);
});

test('a quick tap of the jump key is not missed', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.slamwave?.tick() > 60);
  const restY = (await page.evaluate(() => window.slamwave.player())).y;

  // Pressed and released at once, faster than one frame.
  await page.keyboard.press('Space');
  await page.waitForFunction((from) => window.slamwave.player().y > from + 0.5, restY);
});

test('M switches sound off and on, and the choice is shown', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.slamwave?.tick() > 10);
  await expect(page.locator('#sound')).toHaveText('Sound on');

  await page.keyboard.press('KeyM');
  await expect(page.locator('#sound')).toHaveText('Sound off');
  expect((await page.evaluate(() => window.slamwave.audio())).muted).toBe(true);

  // The choice is remembered when the page is loaded again.
  await page.reload();
  await page.waitForFunction(() => window.slamwave?.tick() > 10);
  await expect(page.locator('#sound')).toHaveText('Sound off');

  await page.keyboard.press('KeyM');
  await expect(page.locator('#sound')).toHaveText('Sound on');
});

test('clearing a round offers three upgrades, and a number key takes one', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.slamwave?.tick() > 10);
  await page.keyboard.press('Enter');
  await expect(page.locator('#upgrade')).toBeHidden();

  // Break everything as it arrives until the round gives out.
  await page.waitForFunction(
    () => {
      window.slamwave.breakAll();
      return window.slamwave.game().phase === 'upgrade';
    },
    null,
    { timeout: 50_000 },
  );

  const panel = page.locator('#upgrade');
  await expect(panel).toBeVisible();
  await expect(panel.locator('li')).toHaveCount(3);
  expect((await page.evaluate(() => window.slamwave.game())).score).toBeGreaterThan(0);

  await page.keyboard.press('Digit2');
  await expect(panel).toBeHidden();
  await expect(page.locator('#round')).toContainText('Round 2 / 20');
});

test('a finished game goes on the high-score table and is still there after a reload', async ({
  page,
}) => {
  test.setTimeout(150_000);
  await page.goto('/');
  await page.waitForFunction(() => window.slamwave?.tick() > 10);
  await page.evaluate(() => localStorage.removeItem('slamwave.scores'));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.slamwave.game().phase === 'fight');

  // Score something, then lose every life.
  await page.waitForFunction(() => window.slamwave.enemies().length > 0);
  await page.evaluate(() => window.slamwave.breakAll());
  await page.waitForFunction(() => window.slamwave.game().score > 0);

  await page.evaluate(() => window.slamwave.hold({ moveX: 1, moveZ: 0 }));
  await page.waitForFunction(() => window.slamwave.game().phase === 'lost', null, {
    timeout: 140_000,
  });
  await page.evaluate(() => window.slamwave.release());

  // Read the score only now: enemies that chased the ball over the edge added to it.
  const score = (await page.evaluate(() => window.slamwave.game())).score;
  const rows = page.locator('#scores li');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText(String(score));
  await expect(rows.first()).toHaveClass(/latest/);

  await page.reload();
  await page.waitForFunction(() => window.slamwave?.tick() > 10);
  await expect(page.locator('#scores li')).toHaveCount(1);
  await expect(page.locator('#scores li').first()).toContainText(String(score));
});

test('Q and E change the arena on the start screen, and the choice is remembered', async ({
  page,
}) => {
  await page.goto('/');
  await page.waitForFunction(() => window.slamwave?.tick() > 10);
  await page.evaluate(() => localStorage.removeItem('slamwave.arena'));
  await page.reload();
  await page.waitForFunction(() => window.slamwave?.tick() > 10);

  expect(await page.evaluate(() => window.slamwave.arena())).toBe('drum');
  await expect(page.locator('#arena-name')).toHaveText('The Drum');

  await page.keyboard.press('KeyE');
  const second = await page.evaluate(() => window.slamwave.arena());
  expect(second).not.toBe('drum');
  await expect(page.locator('#arena-name')).not.toHaveText('The Drum');
  await expect(page.locator('#arena-blurb')).not.toBeEmpty();

  // The new floor is live: the ball settles on it.
  await page.waitForFunction(
    () => window.slamwave.tick() > 60 && window.slamwave.player().grounded,
  );

  // Q goes back, and wraps round from the first arena to the last.
  await page.keyboard.press('KeyQ');
  expect(await page.evaluate(() => window.slamwave.arena())).toBe('drum');
  await page.keyboard.press('KeyQ');
  const last = await page.evaluate(() => window.slamwave.arena());
  expect(last).not.toBe('drum');

  await page.reload();
  await page.waitForFunction(() => window.slamwave?.tick() > 10);
  expect(await page.evaluate(() => window.slamwave.arena())).toBe(last);

  // Once a game is running the arena is locked.
  await page.keyboard.press('Enter');
  await page.keyboard.press('KeyE');
  expect(await page.evaluate(() => window.slamwave.arena())).toBe(last);
  await page.evaluate(() => localStorage.removeItem('slamwave.arena'));
});

test('O opens the settings, the arrow keys change them, and the change is saved', async ({
  page,
}) => {
  await page.goto('/');
  await page.waitForFunction(() => window.slamwave?.tick() > 10);
  await page.evaluate(() => localStorage.removeItem('slamwave.settings'));
  await page.reload();
  await page.waitForFunction(() => window.slamwave?.tick() > 10);

  const panel = page.locator('#settings');
  const savedSettings = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('slamwave.settings') ?? 'null'));
  await expect(panel).toBeHidden();

  await page.keyboard.press('KeyO');
  await expect(panel).toBeVisible();
  await expect(panel.locator('li')).toHaveCount(4);
  await expect(panel.locator('li.selected')).toContainText('Master volume');
  await expect(panel.locator('li.selected')).toContainText('100%');

  await page.keyboard.press('ArrowLeft');
  await expect(panel.locator('li.selected')).toContainText('90%');
  expect((await savedSettings()).master).toBe(0.9);
  expect((await page.evaluate(() => window.slamwave.audio())).volumes.master).toBe(0.9);

  await page.keyboard.press('ArrowRight');
  await expect(panel.locator('li.selected')).toContainText('100%');
  expect((await savedSettings()).master).toBe(1);

  // Down to the last row, where the arrows go round the graphics choices.
  for (let n = 0; n < 3; n++) await page.keyboard.press('ArrowDown');
  await expect(panel.locator('li.selected')).toContainText('Graphics');
  await page.keyboard.press('ArrowRight');
  await expect(panel.locator('li.selected')).toContainText('High');
  expect((await savedSettings()).graphics).toBe('high');

  // Game keys do nothing while the panel is open.
  await page.keyboard.press('Enter');
  expect((await page.evaluate(() => window.slamwave.game())).phase).toBe('ready');

  await page.keyboard.press('KeyO');
  await expect(panel).toBeHidden();
  await page.evaluate(() => localStorage.removeItem('slamwave.settings'));
});

test('T starts the training, N skips a lesson, and Enter leaves it for a real game', async ({
  page,
}) => {
  await page.goto('/');
  await page.waitForFunction(() => window.slamwave?.tick() > 10);

  const panel = page.locator('#training');
  const screen = page.locator('#screen');
  await expect(panel).toBeHidden();
  await expect(screen).toBeVisible();
  await expect(screen).toContainText('T for training');

  await page.keyboard.press('KeyT');
  await expect(panel).toBeVisible();
  await expect(screen).toBeHidden();
  await expect(panel).toContainText('Training 1 of 7');
  await expect(panel.locator('h2')).toHaveText('Roll');

  await page.keyboard.press('KeyN');
  await expect(panel.locator('h2')).toHaveText('Jump');

  // Two more skips reach the first lesson with something to practise on.
  await page.keyboard.press('KeyN');
  await page.keyboard.press('KeyN');
  await expect(panel.locator('h2')).toHaveText('Break it');
  await page.waitForFunction(() => window.slamwave.enemies().length === 1);
  expect((await page.evaluate(() => window.slamwave.game())).phase).toBe('ready');

  await page.keyboard.press('Enter');
  await expect(panel).toBeHidden();
  const game = await page.evaluate(() => ({
    phase: window.slamwave.game().phase,
    enemies: window.slamwave.enemies().length,
  }));
  expect(game.phase).toBe('intro');
  expect(game.enemies).toBe(0);
});

test('T a second time leaves the training and brings the start screen back', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.slamwave?.tick() > 10);

  await page.keyboard.press('KeyT');
  for (let n = 0; n < 3; n++) await page.keyboard.press('KeyN');
  await page.waitForFunction(() => window.slamwave.enemies().length === 1);

  await page.keyboard.press('KeyT');
  await expect(page.locator('#training')).toBeHidden();
  await expect(page.locator('#screen')).toBeVisible();
  expect(await page.evaluate(() => window.slamwave.enemies().length)).toBe(0);
});

test('a Warden worn down to half its plates breaks the rim on the far side', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => window.slamwave?.tick() > 10);

  // 0 is a hole; the rim along -x starts out solid.
  const farRim = () => page.evaluate(() => window.slamwave.sample(-12.5, 0).cell);
  expect(await farRim()).not.toBe(0);

  await page.evaluate(() => {
    window.slamwave.spawn('warden', 6, 0);
    window.slamwave.wound(3);
  });
  await page.waitForFunction(() => window.slamwave.sample(-12.5, 0).cell === 0);
  await expect(page.locator('#banner')).toContainText('The rim breaks');

  // Restarting puts the rim back.
  await page.keyboard.press('KeyR');
  await page.waitForFunction(() => window.slamwave.sample(-12.5, 0).cell !== 0);
});
