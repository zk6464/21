const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { JSDOM } = require('jsdom');

function seeded(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

async function load(seed = 1) {
  const dom = await JSDOM.fromFile(path.join(__dirname, '../public/index.html'), {
    runScripts: 'dangerously',
    resources: 'usable',
    pretendToBeVisual: true,
    beforeParse(w) { w.__rng = seeded(seed); w.__speed = 0; }
  });
  await new Promise(r => dom.window.addEventListener('load', r));
  return dom.window;
}
const wait = (ms = 20) => new Promise(r => setTimeout(r, ms));
const $ = (w, s) => w.document.querySelector(s);
const $$ = (w, s) => [...w.document.querySelectorAll(s)];
const click = (w, sel) => { const el = typeof sel === 'string' ? $(w, sel) : sel; assert.ok(el, 'missing ' + sel); el.click(); };
const btn = (w, act, v) => $(w, `[data-act="${act}"]${v ? `[data-v="${v}"]` : ''}`);
const shown = (w, sel) => w.getComputedStyle($(w, sel)).display !== 'none';

async function playHand(w) {
  click(w, btn(w, 'deal'));
  await wait();
  if (w.__game.phase === 'insurance') { click(w, btn(w, 'noinsure')); await wait(); }
  let guard = 0;
  while (w.__game.phase === 'play' && guard++ < 30) {
    const hit = btn(w, 'hit');
    if (hit && !hit.disabled && w.__game.hands[w.__game.active] && handTotal(w) < 15) click(w, hit); else click(w, btn(w, 'stand'));
    await wait();
  }
  for (let i = 0; i < 40 && w.__game.phase !== 'over'; i++) await wait();
  assert.equal(w.__game.phase, 'over');
}
const handTotal = w => w.Engine.handValue(w.__game.hands[w.__game.active].cards).total;

test('regression: the hidden overlay and count panel are not displayed on load', async () => {
  const w = await load();
  assert.equal(shown(w, '#scrim'), false);
  assert.equal(shown(w, '#levelRow'), false);
  assert.equal(shown(w, '#counter'), false);
  assert.ok(btn(w, 'deal') && !btn(w, 'deal').disabled);
});

test('betting chips change the bet, clear works', async () => {
  const w = await load();
  const amt = () => $(w, '.amt').textContent;
  assert.equal(amt(), '$20');
  click(w, btn(w, 'chip', '50')); assert.equal(amt(), '$70');
  click(w, btn(w, 'clear')); assert.equal(amt(), '$0');
  assert.ok(btn(w, 'deal').disabled);
});

test('deal shows cards, a hidden hole card, and takes the bet', async () => {
  const w = await load(3);
  click(w, btn(w, 'deal'));
  await wait();
  const g = w.__game;
  assert.equal($$(w, '.hands .pc').length, g.hands[0].cards.length);
  if (g.phase === 'play') {
    assert.equal($$(w, '#table .pc.back').length, 1);
    assert.equal(g.bankroll, 980);
    assert.ok(!btn(w, 'hit').disabled);
  }
});

test('full hands play through and the UI bankroll matches the engine (20 rounds)', async () => {
  const w = await load(11);
  for (let i = 0; i < 20; i++) {
    await playHand(w);
    assert.equal($(w, '#bank').textContent, '$' + w.__game.bankroll.toLocaleString('en-US', { maximumFractionDigits: 2 }));
    assert.ok($(w, '.msg h2').textContent.length > 0);
    click(w, btn(w, 'next'));
    await wait();
    assert.equal(w.__game.phase, 'bet');
  }
});

test('Play mode never shows counts or tags', async () => {
  const w = await load(5);
  await playHand(w);
  assert.equal($$(w, '.tag').length, 0);
  assert.equal(shown(w, '#counter'), false);
});

test('Learn mode shows tags and a running count that matches the engine', async () => {
  const w = await load(8);
  click(w, btn(w, 'mode', 'count'));
  assert.equal(shown(w, '#counter'), true);
  assert.equal(shown(w, '#levelRow'), true);
  await playHand(w);
  const g = w.__game;
  assert.ok($$(w, '.tag').length >= 3);
  const shownCount = $(w, '.big').textContent.replace('−', '-').replace('+', '');
  assert.equal(parseInt(shownCount, 10), g.runningCount);
  // each tag matches Hi-Lo for its card
  const cards = [...g.dealer, ...g.hands.flatMap(h => h.cards)];
  const tags = $$(w, '.tag').map(t => parseInt(t.textContent.replace('−', '-').replace('+', ''), 10));
  assert.equal(tags.reduce((a, b) => a + b, 0), cards.reduce((a, c) => a + w.Engine.hiLo(c.r), 0));
});

test('Practice mode: quiz opens after the hand, correct answer is accepted, wrong is explained', async () => {
  const w = await load(21);
  click(w, btn(w, 'mode', 'count'));
  click(w, btn(w, 'level', 'practice'));
  assert.equal($$(w, '.tag').length, 0);
  await playHand(w);
  await wait(50);
  assert.equal(shown(w, '#scrim'), true);
  assert.match($(w, '#sheet').textContent, /running count/);
  const g = w.__game;
  // answer correctly
  let guard = 0;
  while (parseInt($(w, '#guess').textContent.replace('−', '-'), 10) !== g.runningCount && guard++ < 200) {
    click(w, btn(w, parseInt($(w, '#guess').textContent.replace('−', '-'), 10) < g.runningCount ? 'plus' : 'minus'));
  }
  click(w, btn(w, 'submit'));
  assert.match($(w, '#sheet').textContent, /Correct/);
  assert.match($(w, '#sheet').textContent, /Before this hand/);
  click(w, btn(w, 'next'));
  assert.equal(shown(w, '#scrim'), false);
  // next hand, answer wrong on purpose
  await playHand(w); await wait(50);
  const target = g.runningCount + 3;
  guard = 0;
  while (parseInt($(w, '#guess').textContent.replace('−', '-'), 10) !== target && guard++ < 200) {
    click(w, btn(w, parseInt($(w, '#guess').textContent.replace('−', '-'), 10) < target ? 'plus' : 'minus'));
  }
  click(w, btn(w, 'submit'));
  assert.match($(w, '#sheet').textContent, /Not quite/);
});

test('Test mode hides the breakdown but still grades', async () => {
  const w = await load(2);
  click(w, btn(w, 'mode', 'count'));
  click(w, btn(w, 'level', 'test'));
  await playHand(w); await wait(50);
  click(w, btn(w, 'submit'));
  assert.match($(w, '#sheet').textContent, /Correct|Not quite/);
  assert.doesNotMatch($(w, '#sheet').textContent, /Before this hand/);
  assert.equal(btn(w, 'hint'), null);
});

/** Put exact cards at the top of the shoe: player, dealer up, player, dealer hole, then draws. */
function rig(w, ranks, rc = 0) {
  const c = r => ({ r, s: '♠', id: Math.random() });
  w.__game.shoe = [...Array.from({ length: 150 }, () => c('9')), ...ranks.map(c).reverse()];
  w.__game.runningCount = rc;
}
const text = w => $(w, '#sheet').textContent;

test('Learn tip: the count flips 16 vs 10 to stand and explains why', async () => {
  const w = await load(); click(w, btn(w, 'mode', 'count'));
  rig(w, ['10', '10', '6', '7'], 3);       // count after deal = +2, true count about +0.7
  click(w, btn(w, 'deal')); await wait();
  click(w, btn(w, 'hint'));
  assert.match($(w, '#sheet h2').textContent, /Stand/);
  assert.match(text(w), /The count changes this play/);
  assert.match(text(w), /Basic strategy\s*Hit/);
  assert.match(text(w), /True count[+−0-9]/);
  assert.match(text(w), /What the count says/);
  click(w, btn(w, 'close'));
  assert.equal(shown(w, '#scrim'), false);
  assert.equal(w.__game.phase, 'play');
});

test('Learn tip: at a low count basic strategy stands (hit 16 vs 10)', async () => {
  const w = await load(); click(w, btn(w, 'mode', 'count'));
  rig(w, ['10', '10', '6', '7'], -6);
  click(w, btn(w, 'deal')); await wait();
  click(w, btn(w, 'hint'));
  assert.match($(w, '#sheet h2').textContent, /Hit/);
  assert.match(text(w), /No change from basic strategy yet/);
  assert.match(text(w), /stand at a true count of \+?0 or higher/);
});

test('Practice tip shows the rule but not your count; Test mode has no tip', async () => {
  const w = await load(); click(w, btn(w, 'mode', 'count')); click(w, btn(w, 'level', 'practice'));
  rig(w, ['10', '10', '6', '7'], 3);
  click(w, btn(w, 'deal')); await wait();
  click(w, btn(w, 'hint'));
  assert.match($(w, '#sheet h2').textContent, /Count-sensitive play/);
  assert.match(text(w), /Basic strategy\s*Hit/);
  assert.doesNotMatch(text(w), /True count[+−0-9]/);
  click(w, btn(w, 'close'));
  const w2 = await load(); click(w2, btn(w2, 'mode', 'count')); click(w2, btn(w2, 'level', 'test'));
  rig(w2, ['10', '10', '6', '7']);
  click(w2, btn(w2, 'deal')); await wait();
  assert.equal(btn(w2, 'hint'), null);
});

test('Play mode has no tip button', async () => {
  const w = await load();
  rig(w, ['10', '10', '6', '7']);
  click(w, btn(w, 'deal')); await wait();
  assert.equal(btn(w, 'hint'), null);
});

/* ---------- insurance ---------- */
test('insurance prompt appears on a dealer ace; taking it against blackjack pays 2:1', async () => {
  const w = await load();
  rig(w, ['10', 'A', '9', 'K']);
  click(w, btn(w, 'deal')); await wait();
  assert.equal(w.__game.phase, 'insurance');
  assert.match($(w, '.msg h2').textContent, /Insurance\?/);
  assert.match($(w, '.msg p').textContent, /\$10/);
  assert.equal($$(w, '#table .pc.back').length, 1);
  assert.equal(btn(w, 'hit'), null);
  click(w, btn(w, 'insure')); await wait();
  assert.equal(w.__game.phase, 'over');
  assert.match($(w, '.msg h2').textContent, /Dealer has blackjack/);
  assert.match($(w, '.msg p').textContent, /Insurance paid \$20/);
  assert.equal($(w, '#bank').textContent, '$1,000');
});

test('declining insurance continues the hand; losing the side bet is reported', async () => {
  const w = await load();
  rig(w, ['10', 'A', '9', '6']);
  click(w, btn(w, 'deal')); await wait();
  click(w, btn(w, 'noinsure')); await wait();
  assert.equal(w.__game.phase, 'play');
  assert.ok(!btn(w, 'hit').disabled);
  click(w, btn(w, 'stand'));
  for (let i = 0; i < 40 && w.__game.phase !== 'over'; i++) await wait();
  assert.match($(w, '.msg h2').textContent, /You win/);
  assert.equal($(w, '#bank').textContent, '$1,020');

  const w2 = await load();
  rig(w2, ['10', 'A', '9', '6']);
  click(w2, btn(w2, 'deal')); await wait();
  click(w2, btn(w2, 'insure')); await wait();
  click(w2, btn(w2, 'stand'));
  for (let i = 0; i < 40 && w2.__game.phase !== 'over'; i++) await wait();
  assert.match($(w2, '.msg p').textContent, /Insurance lost \$10/);
  assert.equal($(w2, '#bank').textContent, '$1,010'); // +20 hand, -10 insurance
});

test('insurance tip follows the +3 rule in Learn mode and hides the count in Practice', async () => {
  const w = await load(); click(w, btn(w, 'mode', 'count'));
  rig(w, ['10', 'A', '9', 'K'], 12);        // count 10, true count about +3.3
  click(w, btn(w, 'deal')); await wait();
  click(w, btn(w, 'hint'));
  assert.match($(w, '#sheet h2').textContent, /Take insurance/);
  assert.match(text(w), /\+3 or higher/);
  click(w, btn(w, 'close'));
  click(w, btn(w, 'noinsure')); await wait();

  const w2 = await load(); click(w2, btn(w2, 'mode', 'count'));
  rig(w2, ['10', 'A', '9', 'K'], 0);        // count -2, skip
  click(w2, btn(w2, 'deal')); await wait();
  click(w2, btn(w2, 'hint'));
  assert.match($(w2, '#sheet h2').textContent, /Skip insurance/);

  const w3 = await load(); click(w3, btn(w3, 'mode', 'count')); click(w3, btn(w3, 'level', 'practice'));
  rig(w3, ['10', 'A', '9', 'K'], 12);
  click(w3, btn(w3, 'deal')); await wait();
  click(w3, btn(w3, 'hint'));
  assert.match($(w3, '#sheet h2').textContent, /Insurance and the count/);
  assert.doesNotMatch(text(w3), /True count[+−0-9]/);
});

test('info sheet opens and closes', async () => {
  const w = await load();
  click(w, btn(w, 'mode', 'count'));
  click(w, btn(w, 'info'));
  assert.equal(shown(w, '#scrim'), true);
  assert.match($(w, '#sheet').textContent, /Hi-Lo/);
  click(w, btn(w, 'close'));
  assert.equal(shown(w, '#scrim'), false);
});

test('split is offered on a pair and plays out', async () => {
  for (let seed = 100; seed < 600; seed++) {
    const w = await load(seed);
    click(w, btn(w, 'deal'));
    await wait();
    const g = w.__game;
    if (g.phase === 'play' && g.canSplit()) {
      click(w, btn(w, 'split'));
      await wait();
      assert.ok(g.hands.length >= 2);
      assert.ok($$(w, '.hands .hand').length >= 2);
      let guard = 0;
      while (g.phase === 'play' && guard++ < 30) { click(w, btn(w, 'stand')); await wait(); }
      for (let i = 0; i < 40 && g.phase !== 'over'; i++) await wait();
      assert.equal(g.phase, 'over');
      assert.match($(w, '.msg h2').textContent, /ahead|behind|Even/);
      return;
    }
  }
  assert.fail('no pair found in 500 seeds');
});

test('tutorial is optional: not shown by default, link only in Count mode', async () => {
  const w = await load();
  assert.equal(shown(w, '#scrim'), false);
  assert.equal(shown(w, '#tutLink'), false);
  click(w, btn(w, 'mode', 'count'));
  assert.equal(shown(w, '#scrim'), false);
  assert.equal(shown(w, '#tutLink'), true);
  assert.match($(w, '#tutLink').textContent, /tutorial/i);
});

test('tutorial walks through every step, drill grades answers, walkthrough reaches +1', async () => {
  const w = await load(4);
  click(w, btn(w, 'mode', 'count'));
  click(w, btn(w, 'tut'));
  assert.equal(shown(w, '#scrim'), true);
  assert.match($(w, '#sheet').textContent, /Why counting works/);
  assert.equal(btn(w, 'tutBack'), null);
  click(w, btn(w, 'tutNext'));
  assert.match($(w, '#sheet').textContent, /Three values/);
  click(w, btn(w, 'tutNext'));
  // drill: answer correctly and incorrectly
  assert.match($(w, '#sheet').textContent, /What is this card worth/);
  const g = () => $(w, '.drillcard .pc b').textContent;
  const val = r => w.Engine.hiLo(r);
  click(w, btn(w, 'tutAns', String(val(g()))));
  assert.match($(w, '#sheet').textContent, /Correct/);
  assert.match($(w, '#sheet').textContent, /1 of 1 right/);
  click(w, btn(w, 'tutCard'));
  const wrong = [1, 0, -1].find(x => x !== val(g()));
  click(w, btn(w, 'tutAns', String(wrong)));
  assert.match($(w, '#sheet').textContent, /Not quite/);
  assert.match($(w, '#sheet').textContent, /1 of 2 right/);
  click(w, btn(w, 'tutNext'));
  // running count walkthrough
  assert.match($(w, '#sheet').textContent, /running count/i);
  for (let i = 0; i < 6; i++) click(w, btn(w, 'tutDeal'));
  assert.equal($(w, '.bigcount').textContent, '+1');
  assert.match($(w, '#sheet').textContent, /The count is \+1/);
  click(w, btn(w, 'tutNext'));
  assert.match($(w, '#sheet').textContent, /True count/);
  click(w, btn(w, 'tutBack'));
  assert.match($(w, '#sheet').textContent, /running count/i);
  click(w, btn(w, 'tutNext'));
  click(w, btn(w, 'tutNext'));
  assert.match($(w, '#sheet').textContent, /The count changes your plays/);
  assert.match($(w, '#sheet').textContent, /Insurance/);
  click(w, btn(w, 'tutNext'));
  assert.match($(w, '#sheet').textContent, /Now practice/);
  assert.equal(btn(w, 'tutNext'), null);
  click(w, btn(w, 'tutDone'));
  assert.equal(shown(w, '#scrim'), false);
  assert.match($(w, '#tutLink').textContent, /Replay/);
});

test('tutorial can be closed early and the game still works afterwards', async () => {
  const w = await load(6);
  click(w, btn(w, 'mode', 'count'));
  click(w, btn(w, 'info'));
  click(w, btn(w, 'tut'));
  assert.match($(w, '#sheet').textContent, /Why counting works/);
  click(w, btn(w, 'close'));
  assert.equal(shown(w, '#scrim'), false);
  await playHand(w);
  assert.equal(w.__game.phase, 'over');
});
