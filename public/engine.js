/*
 * Blackjack engine + Hi-Lo counting helpers.
 * Pure logic, no DOM. Works in the browser (global `Engine`) and in Node (require).
 *
 * Rules: 6 decks, dealer stands on all 17s, blackjack pays 3:2, dealer peeks for
 * blackjack, double on any two cards (also after split), split up to 4 hands,
 * split aces get one card each, insurance offered on a dealer ace (pays 2:1), no surrender.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Engine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SUITS = ['♠', '♥', '♦', '♣'];
  const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const LOW = ['2', '3', '4', '5', '6'];
  const MID = ['7', '8', '9'];
  let nextId = 1;

  /** Hi-Lo tag: 2-6 = +1, 7-9 = 0, 10/J/Q/K/A = -1 */
  function hiLo(rank) {
    if (LOW.includes(rank)) return 1;
    if (MID.includes(rank)) return 0;
    return -1;
  }

  function cardValue(rank) {
    if (rank === 'A') return 11;
    if (rank === '10' || rank === 'J' || rank === 'Q' || rank === 'K') return 10;
    return parseInt(rank, 10);
  }

  /** Best total of a hand. `soft` is true when an ace is still counted as 11. */
  function handValue(cards) {
    let total = 0, aces = 0;
    for (const c of cards) {
      total += cardValue(c.r);
      if (c.r === 'A') aces++;
    }
    while (total > 21 && aces > 0) { total -= 10; aces--; }
    return { total, soft: aces > 0 };
  }

  const isNatural = cards => cards.length === 2 && handValue(cards).total === 21;

  function createShoe(decks, rng) {
    const shoe = [];
    for (let d = 0; d < decks; d++)
      for (const s of SUITS)
        for (const r of RANKS) shoe.push({ r, s, id: nextId++ });
    for (let i = shoe.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [shoe[i], shoe[j]] = [shoe[j], shoe[i]];
    }
    return shoe;
  }

  /**
   * Basic strategy (6 decks, dealer stands on 17, double after split allowed).
   * Returns 'hit' | 'stand' | 'double' | 'split'.
   */
  function basicStrategy(cards, dealerRank, opts) {
    const o = Object.assign({ canDouble: true, canSplit: true }, opts);
    const u = cardValue(dealerRank);
    const { total: t, soft } = handValue(cards);
    const between = (a, b) => u >= a && u <= b;

    if (o.canSplit && cards.length === 2 && cardValue(cards[0].r) === cardValue(cards[1].r)) {
      const p = cardValue(cards[0].r);
      let split = false;
      if (p === 11 || p === 8) split = true;
      else if (p === 9) split = u !== 7 && u <= 9;
      else if (p === 7) split = u <= 7;
      else if (p === 6) split = u <= 6;
      else if (p === 4) split = u === 5 || u === 6;
      else if (p === 3 || p === 2) split = u <= 7;
      if (split) return 'split';
    }

    let a;
    if (soft) {
      if (t <= 12) a = 'hit';
      else if (t <= 14) a = between(5, 6) ? 'double' : 'hit';
      else if (t <= 16) a = between(4, 6) ? 'double' : 'hit';
      else if (t === 17) a = between(3, 6) ? 'double' : 'hit';
      else if (t === 18) a = between(3, 6) ? 'double' : u <= 8 ? 'stand' : 'hit';
      else a = 'stand';
    } else {
      if (t <= 8) a = 'hit';
      else if (t === 9) a = between(3, 6) ? 'double' : 'hit';
      else if (t === 10) a = u <= 9 ? 'double' : 'hit';
      else if (t === 11) a = u === 11 ? 'hit' : 'double';
      else if (t === 12) a = between(4, 6) ? 'stand' : 'hit';
      else if (t <= 16) a = u <= 6 ? 'stand' : 'hit';
      else a = 'stand';
    }
    if (a === 'double' && !(o.canDouble && cards.length === 2)) a = soft && t === 18 ? 'stand' : 'hit';
    return a;
  }


  /*
   * Count-sensitive plays ("Illustrious 18" subset, Hi-Lo, 6 decks, dealer stands on 17).
   * At a true count >= idx play `hi`, below it play `lo` (lo is the basic strategy move).
   */
  const DEVIATIONS = [
    { hard: 16, u: 10, idx: 0,  hi: 'stand',  lo: 'hit' },
    { hard: 15, u: 10, idx: 4,  hi: 'stand',  lo: 'hit' },
    { hard: 16, u: 9,  idx: 5,  hi: 'stand',  lo: 'hit' },
    { hard: 13, u: 2,  idx: -1, hi: 'stand',  lo: 'hit' },
    { hard: 13, u: 3,  idx: -2, hi: 'stand',  lo: 'hit' },
    { hard: 12, u: 2,  idx: 3,  hi: 'stand',  lo: 'hit' },
    { hard: 12, u: 3,  idx: 2,  hi: 'stand',  lo: 'hit' },
    { hard: 12, u: 4,  idx: 0,  hi: 'stand',  lo: 'hit' },
    { hard: 12, u: 5,  idx: -2, hi: 'stand',  lo: 'hit' },
    { hard: 12, u: 6,  idx: -1, hi: 'stand',  lo: 'hit' },
    { hard: 11, u: 11, idx: 1,  hi: 'double', lo: 'hit' },
    { hard: 10, u: 10, idx: 4,  hi: 'double', lo: 'hit' },
    { hard: 10, u: 11, idx: 4,  hi: 'double', lo: 'hit' },
    { hard: 9,  u: 2,  idx: 1,  hi: 'double', lo: 'hit' },
    { hard: 9,  u: 7,  idx: 3,  hi: 'double', lo: 'hit' },
    { pair10: true, u: 5, idx: 5, hi: 'split', lo: 'stand' },
    { pair10: true, u: 6, idx: 4, hi: 'split', lo: 'stand' }
  ];

  function whyText(rule, atOrAbove) {
    if (rule.hi === 'split') return atOrAbove
      ? 'So many tens are left that each 10 you split will often draw another ten, giving you two strong hands.'
      : 'Not enough tens are left to make splitting worth it, so keep the 20.';
    if (rule.hi === 'double') return atOrAbove
      ? 'Tens and aces are plentiful, so your one extra card is likely to give you a strong total.'
      : 'Without enough tens left, doubling loses its edge, so take the normal play.';
    return atOrAbove
      ? 'More tens remain than usual, so a hit is more likely to bust you. Standing gains value.'
      : 'Fewer tens remain than usual, so a hit is less likely to bust you. Taking a card is safer.';
  }

  /**
   * Best move given the true count. Returns the action, the basic-strategy action, whether the
   * count changed the play, and the count-sensitive rule (if this hand has one).
   */
  function countAdvice(cards, dealerRank, trueCount, opts) {
    const o = Object.assign({ canDouble: true, canSplit: true }, opts);
    const basic = basicStrategy(cards, dealerRank, o);
    const u = cardValue(dealerRank), { total, soft } = handValue(cards);
    const tc = Math.floor(trueCount);
    const pair10 = cards.length === 2 && cardValue(cards[0].r) === 10 && cardValue(cards[1].r) === 10;
    let rule = null;
    if (pair10 && o.canSplit) rule = DEVIATIONS.find(d => d.pair10 && d.u === u) || null;
    if (!rule && !soft && basic !== 'split') rule = DEVIATIONS.find(d => d.hard === total && d.u === u) || null;
    if (!rule) return { action: basic, basic, deviated: false, rule: null, why: '' };
    const atOrAbove = tc >= rule.idx;
    let action = atOrAbove ? rule.hi : rule.lo;
    if (action === 'double' && !(o.canDouble && cards.length === 2)) action = 'hit';
    if (action === 'split' && !o.canSplit) action = 'stand';
    return { action, basic, deviated: action !== basic, rule, atOrAbove, why: whyText(rule, atOrAbove) };
  }

  /** Take insurance only at a true count of +3 or higher. */
  function insuranceAdvice(trueCount) { return Math.floor(trueCount) >= 3; }

  /** Plain-language meaning of a true count, plus a rough player edge in percent. */
  function describeCount(tc) {
    const edge = Math.round((tc - 1) * 0.5 * 10) / 10;
    let mood, text;
    if (tc <= -2) { mood = 'bad'; text = 'The shoe is rich in small cards, which favors the dealer. Bet the minimum.'; }
    else if (tc < 1) { mood = 'neutral'; text = 'The shoe is close to normal, so the house still has a small edge. Bet the minimum.'; }
    else if (tc < 2) { mood = 'fair'; text = 'A few extra tens and aces are left. The game is about even. This is when to start raising your bet.'; }
    else if (tc < 4) { mood = 'good'; text = 'Tens and aces are piling up in the shoe. You have the edge, so raise your bet.'; }
    else { mood = 'great'; text = 'The shoe is packed with tens and aces. You have a clear edge, so bet big and take the count-sensitive plays.'; }
    return { mood, text, edge };
  }

  /** Suggested bet size in units for a true count (simple 1-8 unit spread). */
  function suggestedUnits(trueCount) {
    return trueCount < 2 ? 1 : Math.min(8, Math.floor(trueCount));
  }

  class Game {
    constructor(o = {}) {
      this.decks = o.decks || 6;
      this.rng = o.rng || Math.random;
      this.penetration = o.penetration == null ? 0.75 : o.penetration;
      this.bankroll = o.bankroll == null ? 1000 : o.bankroll;
      this.minBet = o.minBet || 10;
      this.maxHands = 4;
      this.phase = 'bet';            // bet | insurance | play | dealer | over
      this.hands = [];
      this.dealer = [];
      this.holeHidden = false;
      this.active = 0;
      this.roundCards = [];          // cards revealed this round, in order
      this.rcStart = 0;
      this.dealerBust = false;
      this.dealerBlackjack = false;
      this.insurance = 0;
      this.insuranceNet = 0;
      this.shuffle();
    }

    /* ----- shoe & count ----- */
    shuffle() {
      this.shoe = createShoe(this.decks, this.rng);
      this.runningCount = 0;
    }
    needsShuffle() {
      return this.shoe.length < Math.max(60, this.decks * 52 * (1 - this.penetration));
    }
    decksLeft() { return Math.max(0.5, Math.round((this.shoe.length / 52) * 2) / 2); }
    trueCount() { return this.runningCount / this.decksLeft(); }

    _draw() {
      const c = this.shoe.pop();
      if (!c) throw new Error('Shoe is empty');
      return c;
    }
    _see(card) { this.runningCount += hiLo(card.r); this.roundCards.push(card); }
    _deal(target, visible) {
      const c = this._draw();
      target.push(c);
      if (visible) this._see(c);
      return c;
    }

    /* ----- round start ----- */
    startRound(bet) {
      if (this.phase !== 'bet' && this.phase !== 'over') throw new Error('Round in progress');
      if (!(bet >= this.minBet) || bet > this.bankroll) throw new Error('Invalid bet');
      let shuffled = false;
      if (this.needsShuffle()) { this.shuffle(); shuffled = true; }
      this.bankroll -= bet;
      const hand = { cards: [], bet, done: false, doubled: false, fromSplit: false, aceSplit: false, result: null, payout: 0, net: 0 };
      this.hands = [hand];
      this.dealer = [];
      this.roundCards = [];
      this.rcStart = this.runningCount;
      this.dealerBust = false;
      this.dealerBlackjack = false;
      this.insurance = 0;
      this.insuranceNet = 0;
      this.active = 0;
      this.holeHidden = true;
      this._deal(hand.cards, true);
      this._deal(this.dealer, true);
      this._deal(hand.cards, true);
      this._deal(this.dealer, false);
      this.phase = 'play';
      if (this.dealer[0].r === 'A' && this.bankroll >= hand.bet / 2) this.phase = 'insurance';
      else this._peek();
      return { shuffled };
    }

    /* ----- insurance ----- */
    takeInsurance() {
      if (this.phase !== 'insurance') throw new Error('Insurance not offered');
      const stake = this.hands[0].bet / 2;
      this.bankroll -= stake;
      this.insurance = stake;
      this.phase = 'play';
      this._peek();
    }
    declineInsurance() {
      if (this.phase !== 'insurance') throw new Error('Insurance not offered');
      this.phase = 'play';
      this._peek();
    }
    /** Dealer checks for blackjack: settles insurance, and ends the round on any natural. */
    _peek() {
      const hand = this.hands[0], dBJ = isNatural(this.dealer);
      if (this.insurance > 0) {
        if (dBJ) { this.bankroll += this.insurance * 3; this.insuranceNet = this.insurance * 2; }
        else this.insuranceNet = -this.insurance;
      }
      if (isNatural(hand.cards) || dBJ) {
        hand.done = true;
        this.holeHidden = false;
        this._see(this.dealer[1]);
        this._settle();
      }
    }

    /* ----- player actions ----- */
    current() { return this.phase === 'play' ? this.hands[this.active] : null; }
    canHit() { const h = this.current(); return !!h && !h.done; }
    canStand() { return this.canHit(); }
    canDouble() {
      const h = this.current();
      return !!h && !h.done && h.cards.length === 2 && !h.doubled && this.bankroll >= h.bet;
    }
    canSplit() {
      const h = this.current();
      return !!h && !h.done && h.cards.length === 2 &&
        cardValue(h.cards[0].r) === cardValue(h.cards[1].r) &&
        this.hands.length < this.maxHands && this.bankroll >= h.bet;
    }

    hit() {
      if (!this.canHit()) throw new Error('Cannot hit');
      this._deal(this.current().cards, true);
      this._advance();
    }
    stand() {
      if (!this.canStand()) throw new Error('Cannot stand');
      this.current().done = true;
      this._advance();
    }
    double() {
      if (!this.canDouble()) throw new Error('Cannot double');
      const h = this.current();
      this.bankroll -= h.bet;
      h.bet *= 2;
      h.doubled = true;
      this._deal(h.cards, true);
      h.done = true;
      this._advance();
    }
    split() {
      if (!this.canSplit()) throw new Error('Cannot split');
      const h = this.current();
      this.bankroll -= h.bet;
      const ace = h.cards[0].r === 'A';
      const second = { cards: [h.cards.pop()], bet: h.bet, done: false, doubled: false, fromSplit: true, aceSplit: ace, result: null, payout: 0, net: 0 };
      h.fromSplit = true;
      h.aceSplit = ace;
      this.hands.splice(this.active + 1, 0, second);
      this._deal(h.cards, true);
      if (ace) h.done = true;
      this._advance();
    }

    /* Move to the next hand that needs a decision; hand off to the dealer when none are left. */
    _advance() {
      for (;;) {
        const h = this.hands[this.active];
        if (h.cards.length === 1) {
          this._deal(h.cards, true);
          if (h.aceSplit) h.done = true;
        }
        if (!h.done && handValue(h.cards).total >= 21) h.done = true;
        if (!h.done) return;
        if (this.active < this.hands.length - 1) this.active++;
        else { this.phase = 'dealer'; return; }
      }
    }

    /* ----- dealer ----- */
    /** One dealer step. Returns true while there is more to do, false once the round is settled. */
    dealerStep() {
      if (this.phase !== 'dealer') return false;
      if (this.holeHidden) {
        this.holeHidden = false;
        this._see(this.dealer[1]);
        return true;
      }
      const live = this.hands.some(h => handValue(h.cards).total <= 21);
      if (live && handValue(this.dealer).total < 17) {
        this._deal(this.dealer, true);
        return true;
      }
      this._settle();
      return false;
    }
    dealerPlay() { while (this.dealerStep()); }

    _settle() {
      const d = handValue(this.dealer).total;
      this.dealerBlackjack = isNatural(this.dealer);
      this.dealerBust = d > 21;
      for (const h of this.hands) {
        const p = handValue(h.cards).total;
        let result, payout = 0;
        if (p > 21) result = 'bust';
        else if (isNatural(h.cards) && !h.fromSplit) {
          if (this.dealerBlackjack) { result = 'push'; payout = h.bet; }
          else { result = 'blackjack'; payout = h.bet * 2.5; }
        }
        else if (this.dealerBlackjack) result = 'lose';
        else if (d > 21 || p > d) { result = 'win'; payout = h.bet * 2; }
        else if (p < d) result = 'lose';
        else { result = 'push'; payout = h.bet; }
        h.result = result;
        h.payout = payout;
        h.net = payout - h.bet;
        this.bankroll += payout;
      }
      this.phase = 'over';
    }

    /** Clear the table after a round so a new bet can be placed. */
    clearTable() {
      if (this.phase !== 'over') return;
      this.phase = 'bet';
      this.hands = [];
      this.dealer = [];
      this.roundCards = [];
      this.holeHidden = false;
      this.active = 0;
    }

    /* ----- advice ----- */
    advice() {
      const h = this.current();
      if (!h) return null;
      return basicStrategy(h.cards, this.dealer[0].r, { canDouble: this.canDouble(), canSplit: this.canSplit() });
    }
  }

  return { SUITS, RANKS, hiLo, cardValue, handValue, isNatural, createShoe, basicStrategy, countAdvice, insuranceAdvice, describeCount, suggestedUnits, Game };
});
