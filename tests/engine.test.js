const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../public/engine.js');

const card = r => ({ r, s: '♠', id: Math.random() });
const hand = (...rs) => rs.map(card);

/** Build a game whose next cards come out in exactly the order given. */
function rigged(order, bankroll = 1000) {
  const g = new E.Game({ bankroll });
  const filler = Array.from({ length: 150 }, () => card('9'));
  g.shoe = [...filler, ...order.map(card).reverse()];
  g.runningCount = 0;
  return g;
}
// deal order: player, dealer(up), player, dealer(hole), then draws

/** Start a round and decline insurance if it is offered. */
function begin(g, bet) {
  const r = g.startRound(bet);
  if (g.phase === 'insurance') g.declineInsurance();
  return r;
}

function seeded(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

test('Hi-Lo tags', () => {
  for (const r of ['2', '3', '4', '5', '6']) assert.equal(E.hiLo(r), 1);
  for (const r of ['7', '8', '9']) assert.equal(E.hiLo(r), 0);
  for (const r of ['10', 'J', 'Q', 'K', 'A']) assert.equal(E.hiLo(r), -1);
});

test('a full shoe is balanced: 312 cards and Hi-Lo sums to zero', () => {
  const shoe = E.createShoe(6, seeded(1));
  assert.equal(shoe.length, 312);
  assert.equal(shoe.reduce((a, c) => a + E.hiLo(c.r), 0), 0);
  assert.equal(shoe.filter(c => c.r === 'A').length, 24);
  assert.equal(new Set(shoe.map(c => c.id)).size, 312);
});

test('hand values handle soft and hard aces', () => {
  assert.deepEqual(E.handValue(hand('A', 'K')), { total: 21, soft: true });
  assert.deepEqual(E.handValue(hand('A', 'A', '9')), { total: 21, soft: true });
  assert.deepEqual(E.handValue(hand('A', '5', 'K')), { total: 16, soft: false });
  assert.deepEqual(E.handValue(hand('A', '6')), { total: 17, soft: true });
  assert.deepEqual(E.handValue(hand('K', 'Q', '5')), { total: 25, soft: false });
});

test('blackjack pays 3:2 and the hole card is counted', () => {
  const g = rigged(['A', '9', 'K', '7']);
  g.startRound(100);
  assert.equal(g.phase, 'over');
  assert.equal(g.hands[0].result, 'blackjack');
  assert.equal(g.bankroll, 1150);
  // A(-1) 9(0) K(-1) 7(0)
  assert.equal(g.runningCount, -2);
});

test('both blackjack is a push', () => {
  const g = rigged(['A', 'A', 'K', 'Q']);
  begin(g, 50);
  assert.equal(g.hands[0].result, 'push');
  assert.equal(g.bankroll, 1000);
});

test('dealer blackjack beats a normal hand immediately', () => {
  const g = rigged(['10', 'A', '9', 'K']);
  begin(g, 50);
  assert.equal(g.phase, 'over');
  assert.equal(g.hands[0].result, 'lose');
  assert.equal(g.bankroll, 950);
});

test('hole card is hidden from the count until revealed', () => {
  const g = rigged(['10', '6', '9', '5']);
  g.startRound(10);
  assert.equal(g.phase, 'play');
  assert.equal(g.holeHidden, true);
  // 10(-1) 6(+1) 9(0), hole 5 not yet counted
  assert.equal(g.runningCount, 0);
  g.stand();
  g.dealerStep(); // reveals hole: 5 (+1)
  assert.equal(g.runningCount, 1);
});

test('player bust: dealer does not draw, bet is lost', () => {
  const g = rigged(['10', '6', '6', '10', 'K']);
  g.startRound(20);
  g.hit(); // 10+6+K = 26
  assert.equal(g.phase, 'dealer');
  g.dealerPlay();
  assert.equal(g.hands[0].result, 'bust');
  assert.equal(g.dealer.length, 2);
  assert.equal(g.bankroll, 980);
});

test('dealer draws to 17 and busts', () => {
  const g = rigged(['10', '6', '9', '10', 'K']); // dealer 16, draws K -> 26
  g.startRound(10);
  g.stand();
  g.dealerPlay();
  assert.equal(g.dealerBust, true);
  assert.equal(g.hands[0].result, 'win');
  assert.equal(g.bankroll, 1010);
});

test('dealer stands on soft 17', () => {
  const g = rigged(['10', 'A', '8', '6']); // dealer A+6 soft 17
  begin(g, 10);
  g.stand();
  g.dealerPlay();
  assert.equal(g.dealer.length, 2);
  assert.equal(g.hands[0].result, 'win'); // 18 vs 17
});

test('equal totals push', () => {
  const g = rigged(['10', '10', '8', '8']);
  g.startRound(10);
  g.stand();
  g.dealerPlay();
  assert.equal(g.hands[0].result, 'push');
  assert.equal(g.bankroll, 1000);
});

test('double: one card, bet doubles, wins double', () => {
  const g = rigged(['5', '6', '6', '10', '10', '9']); // player 11, double draws 10 = 21; dealer 16 draws 9 = 25
  g.startRound(50);
  assert.equal(g.canDouble(), true);
  g.double();
  assert.equal(g.hands[0].bet, 100);
  assert.equal(g.bankroll, 900);
  g.dealerPlay();
  assert.equal(g.hands[0].result, 'win');
  assert.equal(g.bankroll, 1100);
});

test('cannot double without enough bankroll', () => {
  const g = rigged(['5', '6', '6', '10'], 100);
  g.startRound(100);
  assert.equal(g.canDouble(), false);
  assert.throws(() => g.double());
});

test('split: two hands, each plays out, bankroll accounted', () => {
  // player 8,8 vs dealer 6 (hole 10 = 16). Hand1 gets 3 (11) -> double? just hit 10 -> 21. Hand2 gets 10 (18) stand.
  const g = rigged(['8', '6', '8', '10', '3', '10', '10', '9']);
  g.startRound(10);
  assert.equal(g.canSplit(), true);
  g.split();
  assert.equal(g.hands.length, 2);
  assert.equal(g.bankroll, 980);
  assert.equal(g.active, 0);
  assert.equal(E.handValue(g.hands[0].cards).total, 11);
  g.hit(); // 21, auto done, advance to hand 2 which is dealt a card
  assert.equal(g.active, 1);
  assert.equal(g.hands[1].cards.length, 2);
  g.stand();
  assert.equal(g.phase, 'dealer');
  g.dealerPlay(); // dealer 16 draws 9 -> 25 bust
  assert.deepEqual(g.hands.map(h => h.result), ['win', 'win']);
  assert.equal(g.bankroll, 1020);
});

test('split aces get one card each and 21 is not blackjack', () => {
  const g = rigged(['A', '6', 'A', '10', 'K', '9', '7']); // dealer 16; aces get K and 9
  g.startRound(10);
  g.split();
  assert.equal(g.phase, 'dealer');
  assert.equal(g.hands[0].done && g.hands[1].done, true);
  g.dealerPlay(); // dealer 16 draws 7 -> 23 bust
  assert.deepEqual(g.hands.map(h => h.result), ['win', 'win']);
  assert.equal(g.bankroll, 1020); // 21 pays 1:1 not 3:2
});

test('cannot split more than 4 hands', () => {
  const g = rigged(['8', '6', '8', '10', '8', '8', '8', '8', '8', '8', '8']);
  g.startRound(10);
  g.split(); g.split(); g.split();
  assert.equal(g.hands.length, 4);
  assert.equal(g.canSplit(), false);
});

test('running count equals the sum of tags of every card drawn (fuzz)', () => {
  const rng = seeded(42);
  const g = new E.Game({ rng, bankroll: 1000000 });
  let startShoeSize = g.shoe.length, startBank = g.bankroll, netSum = 0;
  for (let round = 0; round < 3000; round++) {
    if (g.needsShuffle()) { startShoeSize = null; }
    const before = g.bankroll;
    const info = g.startRound(10 + 10 * Math.floor(rng() * 5));
    if (g.phase === 'insurance') { if (rng() < 0.5) g.takeInsurance(); else g.declineInsurance(); }
    if (info.shuffled) startShoeSize = g.shoe.length + g.roundCards.length + (g.holeHidden ? 1 : 0);
    let guard = 0;
    while (g.phase === 'play' && guard++ < 50) {
      const choice = rng();
      if (choice < 0.15 && g.canSplit()) g.split();
      else if (choice < 0.3 && g.canDouble()) g.double();
      else if (choice < 0.65) g.hit();
      else g.stand();
    }
    g.dealerPlay();
    assert.equal(g.phase, 'over');
    assert.equal(g.holeHidden, false);
    // every card taken from the shoe since the shuffle has been seen
    const drawn = startShoeSize === null ? null : startShoeSize - g.shoe.length;
    if (drawn !== null) assert.ok(drawn >= 4);
    // bankroll change equals sum of hand nets
    const net = g.hands.reduce((a, h) => a + h.net, 0) + g.insuranceNet;
    assert.equal(g.bankroll - before, net);
    netSum += net;
    for (const h of g.hands) assert.ok(['win', 'lose', 'push', 'bust', 'blackjack'].includes(h.result));
    if (round % 1 === 0) {
      // balance check: running count + tags of cards still in shoe = 0 (the shoe sums to 0)
      const remaining = g.shoe.reduce((a, c) => a + E.hiLo(c.r), 0);
      assert.equal(g.runningCount + remaining, 0);
    }
  }
  assert.equal(g.bankroll - startBank, netSum);
});

test('shoe reshuffles past the cut card and the count resets', () => {
  const g = new E.Game({ rng: seeded(7), bankroll: 1e6 });
  let shuffles = 0;
  for (let i = 0; i < 80; i++) {
    const r = begin(g, 10);
    if (r.shuffled) shuffles++;
    while (g.phase === 'play') g.stand();
    g.dealerPlay();
  }
  assert.ok(shuffles >= 1);
});

test('rejects bad bets', () => {
  const g = new E.Game({ bankroll: 100 });
  assert.throws(() => g.startRound(0));
  assert.throws(() => g.startRound(200));
});

test('basic strategy spot checks', () => {
  const S = (p, d, o) => E.basicStrategy(hand(...p), d, o);
  assert.equal(S(['A', 'A'], '6'), 'split');
  assert.equal(S(['8', '8'], '10'), 'split');
  assert.equal(S(['10', 'K'], '6'), 'stand');
  assert.equal(S(['5', '6'], '6'), 'double');
  assert.equal(S(['5', '6'], '6', { canDouble: false }), 'hit');
  assert.equal(S(['10', '6'], '10'), 'hit');
  assert.equal(S(['10', '6'], '6'), 'stand');
  assert.equal(S(['10', '2'], '4'), 'stand');
  assert.equal(S(['10', '2'], '2'), 'hit');
  assert.equal(S(['A', '7'], '9'), 'hit');
  assert.equal(S(['A', '7'], '5'), 'double');
  assert.equal(S(['A', '7'], '5', { canDouble: false }), 'stand');
  assert.equal(S(['9', '9'], '7'), 'stand');
  assert.equal(S(['9', '9'], '6'), 'split');
  assert.equal(S(['5', '5'], '6'), 'double');
  assert.equal(S(['8', '8'], '10', { canSplit: false }), 'hit');
});

test('suggested bet units from true count', () => {
  assert.equal(E.suggestedUnits(-3), 1);
  assert.equal(E.suggestedUnits(1.9), 1);
  assert.equal(E.suggestedUnits(2), 2);
  assert.equal(E.suggestedUnits(4.7), 4);
  assert.equal(E.suggestedUnits(20), 8);
});

test('basic strategy: 11 vs ace is a hit (dealer stands on 17), 11 vs 10 doubles', () => {
  assert.equal(E.basicStrategy(hand('5', '6'), 'A'), 'hit');
  assert.equal(E.basicStrategy(hand('5', '6'), '10'), 'double');
});

/* ---------- insurance ---------- */
test('insurance is offered on a dealer ace; hole card stays uncounted', () => {
  const g = rigged(['10', 'A', '9', 'K']);
  g.startRound(100);
  assert.equal(g.phase, 'insurance');
  assert.equal(g.holeHidden, true);
  assert.equal(g.runningCount, -2); // 10(-1) A(-1) 9(0), K not yet seen
  assert.equal(g.canHit(), false);
});

test('insurance wins 2:1 when the dealer has blackjack', () => {
  const g = rigged(['10', 'A', '9', 'K']);
  g.startRound(100);
  g.takeInsurance();
  assert.equal(g.phase, 'over');
  assert.equal(g.insuranceNet, 100);
  assert.equal(g.hands[0].result, 'lose');
  assert.equal(g.bankroll, 1000); // -100 hand, +100 insurance
  assert.equal(g.runningCount, -3); // hole K now counted
});

test('insurance is lost when the dealer has no blackjack and play continues', () => {
  const g = rigged(['10', 'A', '9', '6']); // dealer A+6 = soft 17, player 19
  g.startRound(100);
  g.takeInsurance();
  assert.equal(g.phase, 'play');
  assert.equal(g.insuranceNet, -50);
  assert.equal(g.bankroll, 850);
  g.stand();
  g.dealerPlay();
  assert.equal(g.hands[0].result, 'win');
  assert.equal(g.bankroll, 1050);
});

test('declining insurance against a dealer blackjack loses the bet', () => {
  const g = rigged(['10', 'A', '9', 'K']);
  g.startRound(100);
  g.declineInsurance();
  assert.equal(g.phase, 'over');
  assert.equal(g.insuranceNet, 0);
  assert.equal(g.bankroll, 900);
});

test('even money: player blackjack + insurance nets exactly 1:1', () => {
  const g = rigged(['A', 'A', 'K', '6']); // player BJ, dealer A+6
  g.startRound(100);
  g.takeInsurance();
  assert.equal(g.phase, 'over');
  assert.equal(g.hands[0].result, 'blackjack');
  assert.equal(g.bankroll, 1100);
});

test('player blackjack without insurance still pays 3:2 against a dealer ace', () => {
  const g = rigged(['A', 'A', 'K', '6']);
  g.startRound(100);
  g.declineInsurance();
  assert.equal(g.bankroll, 1150);
});

test('insurance is not offered when it cannot be afforded, and cannot be taken out of turn', () => {
  const g = rigged(['10', 'A', '9', '6'], 100);
  g.startRound(100);
  assert.equal(g.phase, 'play');
  assert.throws(() => g.takeInsurance());
  assert.throws(() => g.declineInsurance());
});

/* ---------- count-aware advice ---------- */
test('count advice: 16 vs 10 flips at a true count of 0', () => {
  const A = tc => E.countAdvice(hand('10', '6'), '10', tc);
  assert.equal(A(-1).action, 'hit');
  assert.equal(A(0).action, 'stand');
  assert.equal(A(0).deviated, true);
  assert.equal(A(-1).deviated, false);
  assert.equal(A(0).basic, 'hit');
  assert.ok(A(0).why.length > 10);
});

test('count advice: thresholds for 15v10, 12v3, 9v2, 10v10', () => {
  const act = (c, d, tc, o) => E.countAdvice(hand(...c), d, tc, o).action;
  assert.equal(act(['10', '5'], '10', 3.9), 'hit');
  assert.equal(act(['10', '5'], '10', 4), 'stand');
  assert.equal(act(['10', '2'], '3', 1.9), 'hit');
  assert.equal(act(['10', '2'], '3', 2), 'stand');
  assert.equal(act(['5', '4'], '2', 0.5), 'hit');
  assert.equal(act(['5', '4'], '2', 1), 'double');
  assert.equal(act(['6', '4'], '10', 4), 'double');
  assert.equal(act(['6', '4'], '10', 4, { canDouble: false }), 'hit');
  assert.equal(act(['6', '5'], 'A', 0), 'hit');
  assert.equal(act(['6', '5'], 'A', 1), 'double');
});

test('count advice: negative counts turn basic stands into hits', () => {
  const act = (tc) => E.countAdvice(hand('10', '2'), '5', tc).action;
  assert.equal(act(-1), 'stand');
  assert.equal(act(-2), 'stand');
  assert.equal(act(-3), 'hit');
});

test('count advice: splitting tens vs 5 and 6, and never deviating a pair of 8s', () => {
  const act = (c, d, tc, o) => E.countAdvice(hand(...c), d, tc, o).action;
  assert.equal(act(['10', 'K'], '6', 3), 'stand');
  assert.equal(act(['10', 'K'], '6', 4), 'split');
  assert.equal(act(['10', 'Q'], '5', 4), 'stand');
  assert.equal(act(['10', 'Q'], '5', 5), 'split');
  assert.equal(act(['10', 'Q'], '5', 5, { canSplit: false }), 'stand');
  for (const tc of [-5, 0, 5]) assert.equal(act(['8', '8'], '10', tc), 'split');
});

test('count advice: hands with no count-sensitive rule return basic strategy', () => {
  const r = E.countAdvice(hand('A', '7'), '9', 5);
  assert.equal(r.action, 'hit');
  assert.equal(r.rule, null);
  assert.equal(r.deviated, false);
});

test('insurance advice and count descriptions', () => {
  assert.equal(E.insuranceAdvice(2.9), false);
  assert.equal(E.insuranceAdvice(3), true);
  assert.equal(E.describeCount(-3).mood, 'bad');
  assert.equal(E.describeCount(0).mood, 'neutral');
  assert.equal(E.describeCount(1.5).mood, 'fair');
  assert.equal(E.describeCount(3).mood, 'good');
  assert.equal(E.describeCount(6).mood, 'great');
  assert.equal(E.describeCount(1).edge, 0);
  assert.equal(E.describeCount(3).edge, 1);
});

/* =====================================================================
 * Audit additions
 * ===================================================================== */
const rankFor = u => (u === 11 ? 'A' : String(u));
const TEN_RANKS = ['10', 'J', 'Q', 'K'];
const ALL_RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

/* ---------- 1. true-count convention ---------- */
test('true count convention: "tc >= index" is exact; truncation or rounding would misplay negatives', () => {
  const act = (c, u, tc) => E.countAdvice(hand(...c), u, tc).action;
  // 16 v 10: index 0. A truncating implementation would stand at -0.5.
  assert.equal(act(['10', '6'], '10', -0.01), 'hit');
  assert.equal(act(['10', '6'], '10', -0.5), 'hit');
  assert.equal(act(['10', '6'], '10', 0), 'stand');
  // 12 v 5: index -2. Truncation would stand at -2.5; nearest rounding would stand at -2.4.
  assert.equal(act(['10', '2'], '5', -2), 'stand');
  assert.equal(act(['10', '2'], '5', -2.01), 'hit');
  assert.equal(act(['10', '2'], '5', -2.5), 'hit');
  // 13 v 2: index -1
  assert.equal(act(['10', '3'], '2', -1), 'stand');
  assert.equal(act(['10', '3'], '2', -1.01), 'hit');
  // 15 v 10: index +4. Nearest rounding would stand at 3.5.
  assert.equal(act(['10', '5'], '10', 3.99), 'hit');
  assert.equal(act(['10', '5'], '10', 4), 'stand');
  // insurance uses the same rule
  assert.equal(E.insuranceAdvice(2.99), false);
  assert.equal(E.insuranceAdvice(3), true);
  assert.equal(E.insuranceAdvice(-0.5), false);
});

test('true count convention: exact comparison equals flooring first, for every rule on a fine grid', () => {
  for (const rule of E.DEVIATIONS) {
    const cards = rule.pair10 ? hand('10', 'K') : hand(...repHand(rule.hard));
    const up = rankFor(rule.u);
    for (let i = -160; i <= 160; i++) {
      const tc = i / 20;
      assert.equal(E.countAdvice(cards, up, tc).action, E.countAdvice(cards, up, Math.floor(tc)).action, `tc ${tc}`);
    }
  }
});

test('count functions reject a non-finite true count instead of guessing', () => {
  for (const bad of [NaN, Infinity, undefined, null, '2']) {
    assert.throws(() => E.countAdvice(hand('10', '6'), '10', bad), TypeError);
    assert.throws(() => E.insuranceAdvice(bad), TypeError);
  }
});

function repHand(total) {
  return { 16: ['10', '6'], 15: ['10', '5'], 13: ['10', '3'], 12: ['10', '2'], 11: ['5', '6'], 10: ['6', '4'], 9: ['5', '4'] }[total];
}

test('decksLeft counts a hidden hole card as unseen', () => {
  const g = new E.Game();
  const filler = n => Array.from({ length: n }, () => card('9'));
  g.shoe = filler(38);          // 38 cards = 0.73 decks
  g.holeHidden = false;
  assert.equal(g.decksLeft(), 0.5);
  g.holeHidden = true;          // +1 hole card = 39 cards = 0.75 decks -> rounds to 1.0
  assert.equal(g.decksLeft(), 1);
  g.runningCount = 3;
  assert.equal(g.trueCount(), 3);
});

/* ---------- 2. 11 vs ace and table consistency ---------- */
test('hard 11: hit vs ace, double vs 2-10 (6D, S17); the count turns 11 v A into a double at +1', () => {
  for (let u = 2; u <= 10; u++) assert.equal(E.basicStrategy(hand('5', '6'), rankFor(u)), 'double');
  assert.equal(E.basicStrategy(hand('5', '6'), 'A'), 'hit');
  assert.equal(E.countAdvice(hand('5', '6'), 'A', 0.99).action, 'hit');
  const r = E.countAdvice(hand('5', '6'), 'A', 1);
  assert.deepEqual([r.action, r.basic, r.deviated], ['double', 'hit', true]);
});

test('every count rule is consistent with basicStrategy: exactly one side is basic, the other is the deviation', () => {
  for (const rule of E.DEVIATIONS) {
    const cards = rule.pair10 ? hand('10', 'K') : hand(...repHand(rule.hard));
    const up = rankFor(rule.u);
    const basic = E.basicStrategy(cards, up);
    assert.notEqual(rule.hi, rule.lo);
    assert.ok(basic === rule.hi || basic === rule.lo, `${JSON.stringify(rule)} basic=${basic}`);
    const above = E.countAdvice(cards, up, rule.idx), below = E.countAdvice(cards, up, rule.idx - 1);
    assert.equal(above.action, rule.hi);
    assert.equal(below.action, rule.lo);
    assert.equal(above.deviated, basic !== rule.hi);
    assert.equal(below.deviated, basic !== rule.lo);
    assert.equal(above.basic, basic);
  }
});

/* ---------- 3. split-20 deviations ---------- */
test('ten-value pairs: basic strategy never splits; the count split is labelled as a deviation', () => {
  for (const a of TEN_RANKS) for (const b of TEN_RANKS) for (const u of ALL_RANKS)
    assert.equal(E.basicStrategy(hand(a, b), u), 'stand', `${a},${b} v ${u}`);
  const v6 = E.countAdvice(hand('K', 'Q'), '6', 4);
  assert.deepEqual([v6.action, v6.basic, v6.deviated], ['split', 'stand', true]);
  assert.equal(v6.rule.pair10, true);
  assert.equal(v6.rule.idx, 4);
  const v5 = E.countAdvice(hand('10', 'J'), '5', 5);
  assert.deepEqual([v5.action, v5.basic, v5.deviated], ['split', 'stand', true]);
  // just below the index: stand, no deviation, but the rule is still reported
  const low = E.countAdvice(hand('K', 'Q'), '6', 3.99);
  assert.deepEqual([low.action, low.deviated, low.rule.idx], ['stand', false, 4]);
  // other upcards never split tens, whatever the count
  for (const u of ['2', '3', '4', '7', '8', '9', '10', 'A']) {
    const r = E.countAdvice(hand('K', 'Q'), u, 20);
    assert.deepEqual([r.action, r.deviated, r.rule], ['stand', false, null]);
  }
  // cannot split -> stand
  assert.equal(E.countAdvice(hand('K', 'Q'), '6', 10, { canSplit: false }).action, 'stand');
});

test('countAdvice sweep: deviated <=> action differs from basic; availability is respected', () => {
  let deviations = 0;
  for (const a of ALL_RANKS) for (const b of ALL_RANKS) for (const u of ALL_RANKS)
    for (const canDouble of [true, false]) for (const canSplit of [true, false])
      for (let tc = -6; tc <= 8; tc += 0.5) {
        const o = { canDouble, canSplit }, cards = hand(a, b);
        const r = E.countAdvice(cards, u, tc, o);
        assert.equal(r.basic, E.basicStrategy(cards, u, o));
        assert.equal(r.deviated, r.action !== r.basic);
        if (r.deviated) {
          deviations++;
          assert.ok(r.rule, 'a deviation must come from a listed rule');
          assert.ok(r.why.length > 0);
          if (r.action === 'split') assert.equal(r.rule.pair10, true, 'only ten-value pairs split by count');
        }
        if (!canSplit) assert.notEqual(r.action, 'split');
        if (!canDouble) assert.notEqual(r.action, 'double');
        assert.ok(['hit', 'stand', 'double', 'split'].includes(r.action));
      }
  assert.ok(deviations > 1000);
});

/* ---------- 3b. Game.advice ---------- */
test('Game.advice: default is basic strategy; { count: true } uses the live true count', () => {
  const g = rigged(['10', '10', '6', '7']);       // 16 v 10
  g.startRound(10);
  assert.equal(g.phase, 'play');
  g.runningCount = 2;                             // unseen 151 cards -> 3 decks -> tc about +0.7
  assert.equal(g.advice(), 'hit');                // basic strategy
  assert.equal(g.advice({ count: true }), 'stand');
  const d = g.advice({ count: true, detail: true });
  assert.deepEqual([d.action, d.basic, d.deviated], ['stand', 'hit', true]);
  assert.deepEqual(g.advice({ detail: true }).deviated, false);
  g.runningCount = -1;                            // tc about -0.3
  assert.equal(g.advice({ count: true }), 'hit');
  assert.equal(g.advice({ count: true, detail: true }).deviated, false);
});

test('Game.advice at the insurance prompt: decline by default, insure at true count +3', () => {
  const g = rigged(['10', 'A', '9', 'K']);
  g.startRound(10);
  assert.equal(g.phase, 'insurance');
  g.runningCount = -2;
  assert.equal(g.advice(), 'decline');
  assert.equal(g.advice({ count: true }), 'decline');
  g.runningCount = 10;                            // 10 / 3 decks = +3.3
  assert.equal(g.advice(), 'decline');
  assert.equal(g.advice({ count: true }), 'insure');
  assert.equal(g.advice({ count: true, detail: true }).deviated, true);
});

test('Game.advice returns null when there is no decision', () => {
  const g = new E.Game();
  assert.equal(g.advice(), null);
  assert.equal(g.advice({ count: true }), null);
});

/* ---------- 4. phase transitions and bet / insurance guards ---------- */
test('bets must be whole, even numbers within [minBet, bankroll]', () => {
  const g = rigged(['10', '6', '9', '7']);
  for (const bad of [15, 11, 12.5, 9.99, 8, 0, -10, NaN, Infinity, '20', null, undefined, 1002])
    assert.throws(() => g.startRound(bad), /Invalid bet/, String(bad));
  assert.equal(g.phase, 'bet');
  assert.equal(g.bankroll, 1000);
  assert.equal(g.hands.length, 0);
  g.startRound(10);
  assert.equal(g.bankroll, 990);
});

test('startRound: allowed from bet or over, rejected mid-round without changing state', () => {
  const g = rigged(['10', '6', '9', '7', '10', '6', '9', '7']);
  g.startRound(10);
  for (const phase of ['play']) {
    const snap = JSON.stringify([g.phase, g.bankroll, g.hands, g.dealer, g.runningCount]);
    assert.throws(() => g.startRound(10), /Round in progress/);
    assert.equal(JSON.stringify([g.phase, g.bankroll, g.hands, g.dealer, g.runningCount]), snap);
  }
  g.stand(); g.dealerPlay();
  assert.equal(g.phase, 'over');
  // a rejected bet leaves the finished round on the table
  const cardsOnTable = g.hands[0].cards.length + g.dealer.length;
  assert.throws(() => g.startRound(15));
  assert.equal(g.phase, 'over');
  assert.equal(g.hands[0].cards.length + g.dealer.length, cardsOnTable);
  // a valid bet from 'over' sweeps the table into the discard and deals again
  g.startRound(10);
  assert.equal(g.discard.length, cardsOnTable);
  assert.ok(['play', 'insurance', 'over'].includes(g.phase));
});

test('clearTable: over -> bet, cards swept to the discard, insurance fields reset; no-op otherwise', () => {
  const g = rigged(['10', 'A', '9', 'K']);
  g.startRound(10); g.takeInsurance();              // dealer blackjack, round over, insurance won
  assert.equal(g.phase, 'over');
  assert.equal(g.insuranceNet, 10);
  g.clearTable();
  assert.equal(g.phase, 'bet');
  assert.equal(g.insuranceNet, 0);
  assert.equal(g.discard.length, 4);
  assert.equal(g.hands.length + g.dealer.length, 0);
  g.clearTable();                                    // already 'bet': no-op
  assert.equal(g.discard.length, 4);
});

test('insurance stake is exactly half the bet and re-checked when taken', () => {
  const g = rigged(['10', 'A', '9', '6'], 150);
  g.startRound(100);                                 // bankroll 50 = stake 50 -> offered
  assert.equal(g.phase, 'insurance');
  assert.equal(g.insuranceStake(), 50);
  g.bankroll = 10;                                   // external mutation: no longer affordable
  assert.throws(() => g.takeInsurance(), /Cannot afford insurance/);
  assert.equal(g.phase, 'insurance');                // state untouched, still decidable
  assert.equal(g.bankroll, 10);
  assert.equal(g.insurance, 0);
  g.declineInsurance();
  assert.equal(g.phase, 'play');
});

test('insurance is offered at the exact affordability boundary and skipped just below it', () => {
  const at = rigged(['10', 'A', '9', '6'], 150); at.startRound(100);
  assert.equal(at.phase, 'insurance');
  const below = rigged(['10', 'A', '9', '6'], 148); below.startRound(100); // 48 left < stake 50
  assert.equal(below.phase, 'play');
});

/* ---------- shoe: shuffle guard, penetration, rng edge ---------- */
test('shuffle is refused during a round and allowed between rounds', () => {
  const g = rigged(['10', '6', '9', '7']);
  g.startRound(10);
  assert.throws(() => g.shuffle(), /Cannot shuffle during a round/);
  g.stand(); g.dealerPlay();
  assert.throws(() => g.shuffle(), /clearTable/);   // table still showing
  g.clearTable();
  g.shuffle();
  assert.equal(g.shoe.length, 312);
  assert.equal(g.discard.length, 0);
  assert.equal(g.runningCount, 0);
});

test('75% penetration: reshuffle when 234 of 312 cards (75.0%) have been dealt', () => {
  const g = new E.Game();
  const at = n => { g.shoe = g.shoe.concat(createFiller(400)).slice(0, n); return g.needsShuffle(); };
  assert.equal(at(79), false);   // 74.7% dealt
  assert.equal(at(78), true);    // exactly 75.0%: the cut card is reached
  assert.equal(at(77), true);
  assert.equal(at(312), false);
});
function createFiller(n) { return Array.from({ length: n }, () => card('9')); }

test('createShoe survives an rng that returns exactly 1', () => {
  const shoe = E.createShoe(6, () => 1);
  assert.equal(shoe.length, 312);
  assert.ok(shoe.every(c => c && c.r && c.s));
  assert.equal(new Set(shoe.map(c => c.id)).size, 312);
  assert.equal(shoe.filter(c => c.r === 'A').length, 24);
});

/* ---------- 5. strengthened fuzz invariants ---------- */
const total = cards => E.handValue(cards).total;
const PAYOUT = { blackjack: 2.5, win: 2, push: 1, lose: 0, bust: 0 };

/** Independent oracle for one hand's result (does not use engine state beyond the cards). */
function oracle(cards, dealer, splitRound) {
  const p = total(cards), d = total(dealer), dBJ = dealer.length === 2 && d === 21;
  if (p > 21) return 'bust';
  if (cards.length === 2 && p === 21 && !splitRound) return dBJ ? 'push' : 'blackjack';
  if (dBJ) return 'lose';
  if (d > 21 || p > d) return 'win';
  if (p < d) return 'lose';
  return 'push';
}

/** Every card is in exactly one zone, a full 6-deck set exists, and the Hi-Lo count balances. */
function checkConservation(g) {
  const all = [...g.shoe, ...g.discard, ...g.dealer, ...g.hands.flatMap(h => h.cards)];
  assert.equal(all.length, 312, 'card count');
  assert.equal(new Set(all.map(c => c.id)).size, 312, 'duplicate or missing card');
  const per = {};
  for (const c of all) per[c.r + c.s] = (per[c.r + c.s] || 0) + 1;
  assert.equal(Object.keys(per).length, 52);
  assert.ok(Object.values(per).every(n => n === 6), 'six of every card');
  const unseen = g.shoe.reduce((a, c) => a + E.hiLo(c.r), 0) + (g.holeHidden && g.dealer[1] ? E.hiLo(g.dealer[1].r) : 0);
  assert.equal(g.runningCount + unseen, 0, 'running count must balance against unseen cards');
}

for (const seed of [42, 20261218]) {
  test(`fuzz (seed ${seed}): conservation, independent payout oracle, S17 dealer, insurance, splits, doubles`, () => {
    const rng = seeded(seed);
    const g = new E.Game({ rng, bankroll: 1e7 });
    const seen = { splits: 0, resplits: 0, doubles: 0, insTaken: 0, insWon: 0, shuffles: 0, naturals: 0, dealerDraws: 0, busts: 0 };
    checkConservation(g);
    for (let round = 0; round < 3000; round++) {
      if (g.phase === 'over' && rng() < 0.5) g.clearTable();
      const bet = 10 + 10 * Math.floor(rng() * 5), before = g.bankroll;
      const info = g.startRound(bet);
      if (info.shuffled) seen.shuffles++;
      checkConservation(g);
      let took = false, stake = 0;
      if (g.phase === 'insurance') {
        stake = g.insuranceStake();
        assert.equal(stake, bet / 2);
        if (rng() < 0.5) { g.takeInsurance(); took = true; seen.insTaken++; } else g.declineInsurance();
        checkConservation(g);
      }
      let guard = 0;
      while (g.phase === 'play' && guard++ < 80) {
        const x = rng();
        if (x < 0.5 && g.canSplit()) g.split();
        else if (x < 0.6 && g.canDouble()) g.double();
        else if (x < 0.85 && g.canHit()) g.hit();
        else g.stand();
        checkConservation(g);
      }
      assert.ok(guard < 80);
      while (g.dealerStep()) checkConservation(g);
      checkConservation(g);

      assert.equal(g.phase, 'over');
      assert.equal(g.holeHidden, false);
      const dealer = g.dealer, dT = total(dealer), dBJ = dealer.length === 2 && dT === 21;
      const splitRound = g.hands.length > 1;

      // dealer: draws only below 17 (stands on every 17, soft included), and never when nobody is live
      for (let k = 2; k < dealer.length; k++) assert.ok(total(dealer.slice(0, k)) < 17, 'dealer drew on 17+');
      const live = g.hands.some(h => total(h.cards) <= 21);
      const playerNatural = !splitRound && g.hands[0].cards.length === 2 && total(g.hands[0].cards) === 21;
      if (dealer.length > 2) { assert.ok(dT >= 17); assert.ok(live); }
      if (live && !dBJ && !playerNatural) assert.ok(dT >= 17, 'dealer must finish on 17 or more');
      if (!live || dBJ || playerNatural) assert.equal(dealer.length, 2);
      seen.dealerDraws += dealer.length - 2;

      // every hand matches the independent oracle, payout factor and stake
      let payouts = 0;
      for (const h of g.hands) {
        const exp = oracle(h.cards, dealer, splitRound);
        assert.equal(h.result, exp);
        assert.equal(h.payout, PAYOUT[exp] * h.bet);
        assert.equal(h.bet, h.doubled ? 2 * bet : bet);
        payouts += PAYOUT[exp] * h.bet;
        if (exp === 'bust') seen.busts++;
      }
      const stakes = bet * g.hands.length + bet * g.hands.filter(h => h.doubled).length;
      assert.equal(g.hands.reduce((a, h) => a + h.bet, 0), stakes);
      const insStake = took ? stake : 0;
      const insReturn = took && dBJ ? 3 * insStake : 0;
      assert.equal(g.bankroll, before - stakes - insStake + payouts + insReturn, 'bankroll conservation');
      assert.equal(g.insuranceNet, took ? (dBJ ? 2 * insStake : -insStake) : 0);
      assert.ok(Number.isInteger(g.bankroll), 'bankroll stays whole');

      if (took && dBJ) seen.insWon++;
      if (playerNatural) seen.naturals++;
      if (splitRound) seen.splits++;
      if (g.hands.length > 2) seen.resplits++;
      seen.doubles += g.hands.filter(h => h.doubled).length;
    }
    // the fuzz actually reached the interesting paths
    assert.ok(seen.splits > 100 && seen.resplits > 5 && seen.doubles > 300, JSON.stringify(seen));
    assert.ok(seen.insTaken > 50 && seen.insWon > 3 && seen.naturals > 50 && seen.busts > 300, JSON.stringify(seen));
    assert.ok(seen.shuffles >= 5 && seen.dealerDraws > 500, JSON.stringify(seen));
  });
}
