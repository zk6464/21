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
