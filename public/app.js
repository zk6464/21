/* UI for the blackjack counting trainer. All game rules live in engine.js. */
(function () {
  'use strict';
  const { Game, hiLo, handValue, suggestedUnits, countAdvice, insuranceAdvice, describeCount } = Engine;
  const $ = s => document.querySelector(s);
  const SPEED = typeof window.__speed === 'number' ? window.__speed : 1; // tests set 0
  const sleep = ms => new Promise(r => setTimeout(r, ms * SPEED));
  const fmt = n => (n > 0 ? '+' + n : n < 0 ? '−' + -n : '0');
  const fmt1 = n => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toFixed(1);
  const money = n => '$' + n.toLocaleString('en-US', { maximumFractionDigits: 2 });

  /* ----- saved state ----- */
  let S = { bank: 1000, bet: 20, checks: 0, right: 0, streak: 0, best: 0, tut: false };
  try { Object.assign(S, JSON.parse(localStorage.getItem('count.v1') || '{}')); } catch (e) {}
  if (!(S.bank >= 10)) S.bank = 1000;

  const g = new Game({ rng: window.__rng || Math.random, bankroll: S.bank });
  window.__game = g;

  let mode = 'play', level = 'learn', sheet = null, guess = 0, busy = false, hint = null, note = '';
  const animated = new Set();
  let pending = [];

  const save = () => {
    S.bank = g.bankroll;
    try { localStorage.setItem('count.v1', JSON.stringify(S)); } catch (e) {}
  };
  const maxBet = () => Math.floor(g.bankroll / 10) * 10;
  const countQuiz = () => mode === 'count' && level !== 'learn';

  /* ----- game actions ----- */
  function deal() {
    if (busy || g.phase !== 'bet') return;
    S.bet = Math.min(Math.floor(S.bet / 10) * 10, maxBet()); // engine needs whole, even bets
    if (!(S.bet >= g.minBet)) return;
    hint = null; note = '';
    if (g.startRound(S.bet).shuffled) guess = 0;
    after();
  }
  function after() {
    render();
    if (g.phase === 'dealer') runDealer();
    else if (g.phase === 'over') roundOver();
  }
  async function runDealer() {
    busy = true; render();
    await sleep(500);
    while (g.dealerStep()) { render(); await sleep(550); }
    busy = false;
    render();
    roundOver();
  }
  function roundOver() {
    save();
    render();
    if (countQuiz()) setTimeout(() => { if (g.phase === 'over' && !sheet) { sheet = { type: 'ask' }; render(); } }, 700 * SPEED);
  }
  function act(name) {
    if (busy || g.phase !== 'play') return;
    const ok = { hit: g.canHit, stand: g.canStand, double: g.canDouble, split: g.canSplit }[name].call(g);
    if (!ok) return;
    hint = null;
    g[name]();
    after();
  }
  function showHint() {
    if (g.phase !== 'play' && g.phase !== 'insurance') return;
    sheet = { type: 'tip' };
    render();
  }
  function nextHand() {
    sheet = null; hint = null; note = '';
    g.clearTable();
    if (g.needsShuffle()) { g.shuffle(); guess = 0; note = 'Fresh shoe. The count is back to 0.'; }
    if (g.bankroll < g.minBet) { g.bankroll = 1000; note = 'Out of chips. Your bankroll is reset to $1,000.'; }
    S.bet = Math.min(S.bet, maxBet());
    save();
    render();
  }

  /* ----- rendering ----- */
  function cardHtml(c, tags, down) {
    const key = c.id + (down ? 'b' : 'f');
    const cls = animated.has(key) ? '' : ' in';
    pending.push(key);
    if (down) return `<div class="cw"><div class="pc back${cls}"></div></div>`;
    const red = c.s === '♥' || c.s === '♦', v = hiLo(c.r);
    return `<div class="cw"><div class="pc${red ? ' red' : ''}${cls}"><b>${c.r}</b><span>${c.s}</span></div>` +
      (tags ? `<i class="tag ${v > 0 ? 'p' : v < 0 ? 'n' : ''}">${fmt(v)}</i>` : '') + `</div>`;
  }
  function totalLabel(cards) {
    if (!cards.length) return '';
    const v = handValue(cards);
    return v.total > 21 ? 'Bust' : (v.soft && v.total < 21 ? 'Soft ' : '') + v.total;
  }
  function dealerHtml() {
    const tags = mode === 'count' && level === 'learn';
    const vis = g.holeHidden ? g.dealer.slice(0, 1) : g.dealer;
    const cards = g.dealer.map((c, i) => g.holeHidden && i === 1 ? cardHtml(c, false, true) : cardHtml(c, tags, false)).join('');
    return `<div class="hand"><div class="who"><span>Dealer</span><b>${totalLabel(vis)}</b></div><div class="cards">${cards}</div></div>`;
  }
  function playerHtml() {
    const tags = mode === 'count' && level === 'learn';
    if (!g.hands.length) return `<div class="hands"><div class="hand"><div class="who"><span>You</span><b></b></div><div class="cards"></div></div></div>`;
    const multi = g.hands.length > 1;
    const hs = g.hands.map((h, i) => {
      const label = multi ? `Hand ${i + 1} (${money(h.bet)})` : 'You';
      const active = g.phase === 'play' && i === g.active ? ' active' : '';
      return `<div class="hand${active}"><div class="who"><span>${label}</span><b>${totalLabel(h.cards)}</b></div><div class="cards">${h.cards.map(c => cardHtml(c, tags, false)).join('')}</div></div>`;
    }).join('');
    return `<div class="hands${multi ? ' multi' : ''}">${hs}</div>`;
  }
  function status() {
    if (g.phase === 'bet') return { h: 'Place your bet', s: note };
    if (g.phase === 'insurance') return { h: 'Insurance?', s: `Costs ${money(g.hands[0].bet / 2)}. Pays 2 to 1 if the dealer has blackjack.` };
    if (g.phase === 'dealer') return { h: 'Dealer’s turn', s: '' };
    if (g.phase === 'play') return hint || { h: g.hands.length > 1 ? `Hand ${g.active + 1} of ${g.hands.length}` : 'Your move', s: '' };
    const hs = g.hands, net = hs.reduce((a, h) => a + h.net, 0);
    const ins = g.insuranceNet > 0 ? '. Insurance paid ' + money(g.insuranceNet) : g.insuranceNet < 0 ? '. Insurance lost ' + money(-g.insuranceNet) : '';
    const lab = h => ({ bust: 'Bust', blackjack: 'Blackjack', push: 'Push', lose: g.dealerBlackjack ? 'Dealer has blackjack' : 'Dealer wins', win: g.dealerBust ? 'Dealer busts' : 'You win' })[h.result];
    const s = net > 0 ? 'You won ' + money(net) : net < 0 ? 'You lost ' + money(-net) : 'Your bet is returned';
    if (hs.length === 1) return { h: lab(hs[0]), s: s + ins };
    const short = { bust: 'bust', blackjack: 'blackjack', push: 'push', lose: 'lost', win: 'won' };
    return { h: net > 0 ? 'You come out ahead' : net < 0 ? 'You come out behind' : 'Even', s: s + ins + '. ' + hs.map((h, i) => `Hand ${i + 1} ${short[h.result]}`).join(', ') };
  }
  const CAPS = {
    learn: 'Tags and the count are shown. Tap Show tip to see what the count means for your move.',
    practice: 'The count is hidden. You’ll be quizzed after each hand. Tips show the count rules, not your count.',
    test: 'No help at all. Get 15 in a row to graduate.'
  };

  function render() {
    pending = [];
    $('#bank').textContent = money(g.bankroll);
    document.querySelectorAll('#modeSeg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === mode));
    document.querySelectorAll('#levelSeg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === level));
    const cm = mode === 'count';
    $('#levelRow').hidden = !cm; $('#cap').hidden = !cm; $('#counter').hidden = !cm;
    $('#cap').textContent = CAPS[level];
    $('#tutLink').hidden = !cm;
    $('#tutLink').textContent = S.tut ? 'Replay the tutorial' : 'New to counting? Take the tutorial';
    if (cm) {
      if (level === 'learn') {
        const tc = g.trueCount();
        $('#counter').innerHTML = `<div><div class="big">${fmt(g.runningCount)}</div><div class="lab">Running count</div></div>
          <div class="stats"><div><span>True count </span>${fmt1(tc)}</div><div><span>Decks left </span>${(g.shoe.length / 52).toFixed(1)}</div><div><span>Suggested bet </span>${money(suggestedUnits(tc) * g.minBet)}</div></div>`;
      } else {
        $('#counter').innerHTML = `<div><b>Count hidden</b><div class="muted">Keep it in your head.</div></div>
          <div class="stats"><div><span>Streak </span>${S.streak}</div><div><span>Best </span>${S.best}</div><div><span>Right </span>${S.right} of ${S.checks}</div></div>`;
      }
    }
    const st = status();
    $('#table').innerHTML = dealerHtml() + `<div class="msg"><h2>${st.h}</h2><p>${st.s}</p></div>` + playerHtml();

    let c = '';
    if (g.phase === 'bet') {
      c = `<div class="amt">${money(S.bet)}</div>
        <div class="chips">${[10, 20, 50, 100].map(v => `<button class="chip" data-act="chip" data-v="${v}" ${S.bet + v > g.bankroll ? 'disabled' : ''}>+${v}</button>`).join('')}</div>
        <div class="btns"><button class="btn sec" data-act="clear">Clear bet</button><button class="btn" data-act="deal" ${S.bet < g.minBet || S.bet > g.bankroll ? 'disabled' : ''}>Deal</button></div>`;
    } else if (g.phase === 'insurance') {
      c = `<div class="btns"><button class="btn sec" data-act="noinsure">No thanks</button><button class="btn" data-act="insure">Insure for ${money(g.hands[0].bet / 2)}</button></div>`;
      if (mode === 'count' && level !== 'test') c += `<button class="link" data-act="hint">Show tip</button>`;
    } else if (g.phase === 'play' || g.phase === 'dealer') {
      const off = g.phase !== 'play' || busy;
      c = `<div class="btns"><button class="btn" data-act="hit" ${off || !g.canHit() ? 'disabled' : ''}>Hit</button>
        <button class="btn sec" data-act="stand" ${off || !g.canStand() ? 'disabled' : ''}>Stand</button>
        <button class="btn sec" data-act="double" ${off || !g.canDouble() ? 'disabled' : ''}>Double</button>
        ${g.canSplit() && !off ? '<button class="btn sec" data-act="split">Split</button>' : ''}</div>`;
      if (mode === 'count' && level !== 'test' && !off) c += `<button class="link" data-act="hint">Show tip</button>`;
    } else if (g.phase === 'over') {
      c = countQuiz() && !sheet
        ? `<button class="btn" data-act="ask">Check your count</button>`
        : `<button class="btn" data-act="next">Next hand</button>`;
    }
    $('#controls').innerHTML = c;
    renderSheet();
    pending.forEach(k => animated.add(k));
  }


  /* ----- tips: what the count means for this decision ----- */
  const LBL = { hit: 'Hit', stand: 'Stand', double: 'Double', split: 'Split' };
  function tipHtml() {
    const learn = level === 'learn', tc = g.trueCount(), d = describeCount(tc);
    const edge = (d.edge > 0 ? '+' : d.edge < 0 ? '−' : '') + Math.abs(d.edge).toFixed(1) + '%';
    const close = '<button class="btn" data-act="close">Got it</button>';
    if (g.phase === 'insurance') {
      const take = insuranceAdvice(tc);
      let h = `<h2>${learn ? (take ? 'Take insurance' : 'Skip insurance') : 'Insurance and the count'}</h2>
        <p>Insurance pays 2 to 1 if the dealer has blackjack, so it only pays off if the hole card is a ten more than one time in three. In a fresh shoe about 31% of unseen cards are tens, so it loses money over time.</p>`;
      if (learn) h += `<div class="vals"><div>True count<b>${fmt1(tc)}</b></div></div>
        <p>${take ? 'Enough tens are left that the hole card is a ten more than a third of the time, so insurance is a good bet.' : 'Not enough tens are left in the shoe yet, so skip it.'}</p>`;
      h += `<p><b>The rule:</b> take insurance at a true count of +3 or higher, and skip it below that.${learn ? '' : ' Work out your own true count and decide.'}</p>`;
      return h + close;
    }
    const h0 = g.current(), up = g.dealer[0].r, v = handValue(h0.cards);
    const adv = countAdvice(h0.cards, up, tc, { canDouble: g.canDouble(), canSplit: g.canSplit() });
    const pair = h0.cards.length === 2 && h0.cards[0].r === h0.cards[1].r;
    const desc = pair ? `a pair of ${h0.cards[0].r}s` : `${v.soft ? 'soft ' : ''}${v.total}`;
    const r = adv.rule;
    const ruleLine = r ? `This hand is count-sensitive: ${LBL[r.hi].toLowerCase()} at a true count of ${fmt(r.idx)} or higher, otherwise ${LBL[r.lo].toLowerCase()}.` : '';
    if (!learn) {
      return `<h2>${r ? 'Count-sensitive play' : LBL[adv.basic]}</h2><p>${desc} against a dealer ${up}.</p>
        <div class="vals"><div>Basic strategy<b>${LBL[adv.basic]}</b></div></div>
        <p>${r ? ruleLine + ' Check your own true count: the running count divided by the decks left.' : 'The count doesn’t change this play. Just follow basic strategy.'}</p>` + close;
    }
    let body;
    if (adv.deviated) body = `<p><b>The count changes this play.</b> ${adv.why}</p><p>${ruleLine}</p>`;
    else if (r) body = `<p><b>No change from basic strategy yet.</b> ${ruleLine}</p>`;
    else body = `<p>Basic strategy applies. The count doesn’t change this play.</p>`;
    return `<h2>${LBL[adv.action]}</h2><p>${desc} against a dealer ${up}.</p>
      <div class="vals"><div>True count<b>${fmt1(tc)}</b></div><div>Basic strategy<b>${LBL[adv.basic]}</b></div><div>With the count<b>${LBL[adv.action]}</b></div></div>
      ${body}<p><b>What the count says:</b> ${d.text} Rough player edge: ${edge}.</p>` + close;
  }

  /* ----- optional tutorial ----- */
  const WALK = ['5', 'K', '9', '3', 'A', '6'];
  const TUT_LAST = 6;
  function newDrill(t) {
    const rnd = window.__rng || Math.random;
    const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
    t.card = { r: ranks[Math.floor(rnd() * ranks.length)], s: ['♠', '♥', '♦', '♣'][Math.floor(rnd() * 4)] };
    t.ans = null;
  }
  function tutHtml(t) {
    const i = t.i;
    let b = '';
    if (i === 0) {
      b = `<h2>Why counting works</h2>
        <p>Tens and aces help <b>you</b>. They make blackjacks and push the dealer into busting. Small cards help the <b>dealer</b>.</p>
        <p>Cards that leave the shoe are gone for good. If lots of small cards have been dealt, the cards still to come are richer in tens and aces, and the odds tilt your way.</p>
        <p>Counting is just keeping track of that tilt, one card at a time. It takes a few minutes to learn the basics.</p>`;
    } else if (i === 1) {
      b = `<h2>Three values</h2><p>Hi-Lo sorts every card into one of three groups.</p>
        <div class="vals"><div>2, 3, 4, 5, 6<b class="ok">+1</b></div><div>7, 8, 9<b>0</b></div><div>10, J, Q, K, A<b class="bad">−1</b></div></div>
        <p>Low cards leaving the shoe is good news for you, so they add one. High cards leaving is bad news, so they subtract one.</p>`;
    } else if (i === 2) {
      if (!t.card) newDrill(t);
      const red = t.card.s === '♥' || t.card.s === '♦', v = hiLo(t.card.r);
      b = `<h2>Try it</h2><p>What is this card worth?</p>
        <div class="drillcard"><div class="pc${red ? ' red' : ''}"><b>${t.card.r}</b><span>${t.card.s}</span></div></div>`;
      if (t.ans === null) {
        b += `<div class="btns"><button class="btn sec" data-act="tutAns" data-v="1">+1</button><button class="btn sec" data-act="tutAns" data-v="0">0</button><button class="btn sec" data-act="tutAns" data-v="-1">−1</button></div>`;
      } else {
        const why = v > 0 ? 'a low card' : v < 0 ? 'a ten or an ace' : 'a middle card';
        b += t.ans === v
          ? `<p class="ok"><b>Correct.</b> ${t.card.r} is ${why}, so it’s ${fmt(v)}.</p>`
          : `<p class="bad"><b>Not quite.</b> ${t.card.r} is ${why}, so it’s ${fmt(v)}.</p>`;
        b += `<button class="btn sec" data-act="tutCard">Next card</button>`;
      }
      b += `<p>${t.score || 0} of ${t.total || 0} right. Get a few in a row, then move on.</p>`;
    } else if (i === 3) {
      const k = t.k || 0, run = WALK.slice(0, k).reduce((x, r) => x + hiLo(r), 0);
      b = `<h2>Keep a running count</h2><p>Start at 0. Add each card’s value as it appears, and just remember the total.</p>
        <div class="bigcount">${fmt(run)}</div>
        <div class="mini">${WALK.slice(0, k).map(r => { const v = hiLo(r); return `<i>${r}<em class="${v > 0 ? 'ok' : v < 0 ? 'bad' : ''}">${fmt(v)}</em></i>`; }).join('') || '<i>No cards yet</i>'}</div>`;
      b += k < WALK.length
        ? `<button class="btn sec" data-act="tutDeal">Deal a card</button>`
        : `<p><b>The count is ${fmt(run)}.</b> Tip: pair cards that cancel out, like a 5 and a King, and skip the middle cards. It’s faster than adding one by one.</p>`;
    } else if (i === 4) {
      b = `<h2>True count and betting</h2>
        <p>The running count matters more when few cards are left. So divide it by the <b>decks remaining</b> to get the <b>true count</b>.</p>
        <div class="vals"><div>Running count<b>+6</b></div><div>Decks left<b>3</b></div><div>True count<b>+2</b></div></div>
        <p>The higher the true count, the more tens and aces remain. Bet the minimum when it’s +1 or lower, and raise your bet as it climbs. Learn mode suggests a bet for you.</p>`;
    } else if (i === 5) {
      b = `<h2>The count changes your plays</h2>
        <p>Basic strategy is the best play for an average shoe. When the count runs high or low, a few plays flip. These are the ones that matter most:</p>
        <div class="vals"><div>16 against 10<b>stand at 0+</b></div><div>12 against 3<b>stand at +2</b></div><div>10 against 10<b>double at +4</b></div><div>Insurance<b>take at +3</b></div></div>
        <p>The idea is the same each time. A high count means more tens left, so a hit is likelier to bust you and a double is likelier to win. In Learn mode, tap <b>Show tip</b> during a hand and it tells you what the count means for that exact decision.</p>`;
    } else {
      b = `<h2>Now practice</h2>
        <p><b>Learn</b> shows every tag and the count, so play a few hands and watch it move.</p>
        <p><b>Practice</b> hides them and quizzes you after each hand, then shows you where you went wrong. Tips show the count rules without giving away your count.</p>
        <p><b>Test</b> removes all help. Get 15 in a row and you’re ready.</p>`;
    }
    const dots = `<div class="dots">${[0, 1, 2, 3, 4, 5, 6].map(n => `<i class="${n <= i ? 'on' : ''}"></i>`).join('')}</div>`;
    const nav = `<div class="btns">${i > 0 ? '<button class="btn sec" data-act="tutBack">Back</button>' : ''}<button class="btn" data-act="${i === TUT_LAST ? 'tutDone' : 'tutNext'}">${i === TUT_LAST ? 'Start practicing' : 'Next'}</button></div>`;
    return dots + b + nav + `<button class="link" data-act="close">Close tutorial</button>`;
  }

  function renderSheet() {
    const sc = $('#scrim'), sh = $('#sheet');
    if (!sheet) { sc.hidden = true; return; }
    sc.hidden = false;
    let h = '';
    if (sheet.type === 'ask') {
      h = `<h2>What’s the running count?</h2><p>Count every card shown since the shuffle, including the dealer’s hole card.</p>
        <div class="step"><button data-act="minus" aria-label="Lower">−</button><output id="guess">${fmt(guess)}</output><button data-act="plus" aria-label="Raise">+</button></div>
        <button class="btn" data-act="submit">Check</button>`;
    } else if (sheet.type === 'result') {
      const delta = g.runningCount - g.rcStart;
      h = `<h2 class="${sheet.ok ? 'ok' : 'bad'}">${sheet.ok ? 'Correct' : 'Not quite'}</h2>
        <p>${sheet.ok ? `The count is <b>${fmt(g.runningCount)}</b>.` : `You said <b>${fmt(sheet.said)}</b>. The count is <b>${fmt(g.runningCount)}</b>.`}</p>`;
      if (level === 'practice') {
        h += `<div class="mini">${g.roundCards.map(c => { const v = hiLo(c.r); return `<i>${c.r}${c.s}<em class="${v > 0 ? 'ok' : v < 0 ? 'bad' : ''}">${fmt(v)}</em></i>`; }).join('')}</div>
          <div class="vals"><div>Before this hand<b>${fmt(g.rcStart)}</b></div><div>This hand<b>${fmt(delta)}</b></div><div>Count now<b>${fmt(g.runningCount)}</b></div></div>`;
      }
      h += `<p>${S.right} of ${S.checks} checks right. Streak ${S.streak}.</p>`;
      if (level === 'test' && S.streak >= 15) h += `<p class="ok"><b>15 in a row. You’re ready to try it at speed.</b></p>`;
      h += `<button class="btn" data-act="next">Next hand</button>`;
    } else if (sheet.type === 'tip') {
      h = tipHtml();
    } else if (sheet.type === 'tut') {
      h = tutHtml(sheet);
    } else {
      h = `<h2>Counting with Hi-Lo</h2>
        <p>Give every card a value and keep a running total. It tells you how rich the shoe is in tens and aces.</p>
        <div class="vals"><div>2, 3, 4, 5, 6<b class="ok">+1</b></div><div>7, 8, 9<b>0</b></div><div>10, J, Q, K, A<b class="bad">−1</b></div></div>
        <p><b>Count every card you see,</b> including the dealer’s hole card when it flips. Cancel pairs as you go: a 5 and a King make 0.</p>
        <p><b>True count</b> is the running count divided by decks left. A high number means more tens and aces remain, which favors you. Raise your bet at +2 or higher and bet the minimum below that.</p>
        <p><b>Learn</b> shows tags and the count. <b>Practice</b> hides them and quizzes you after each hand. <b>Test</b> adds no help, and 15 correct in a row means you’re ready.</p>
        <p>Rules here: 6 decks, dealer stands on all 17s, blackjack pays 3 to 2, double on any two cards, split up to 4 hands, split aces get one card, insurance when the dealer shows an ace (pays 2 to 1), no surrender. Counting in your head is legal, but casinos can ask counters to leave.</p>
        <p><a href="https://en.wikipedia.org/wiki/Card_counting" target="_blank" rel="noopener">Read more on Wikipedia</a></p>
        <button class="btn sec" data-act="tut">Start the tutorial</button>
        <button class="btn" data-act="close">Done</button>`;
    }
    sh.innerHTML = h;
  }

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-act]');
    if (!b || b.disabled) return;
    const v = b.dataset.v, idle = !busy && (g.phase === 'bet' || g.phase === 'over');
    switch (b.dataset.act) {
      case 'mode': if (idle) { mode = v; render(); } break;
      case 'level': if (idle) { level = v; render(); } break;
      case 'chip': if (g.phase === 'bet') { S.bet = Math.min(maxBet(), S.bet + (+v)); render(); } break;
      case 'clear': if (g.phase === 'bet') { S.bet = 0; render(); } break;
      case 'deal': deal(); break;
      case 'hit': case 'stand': case 'double': case 'split': act(b.dataset.act); break;
      case 'hint': showHint(); break;
      case 'insure': case 'noinsure':
        if (!busy && g.phase === 'insurance') { if (b.dataset.act === 'insure') g.takeInsurance(); else g.declineInsurance(); after(); }
        break;
      case 'ask': if (g.phase === 'over') { sheet = { type: 'ask' }; render(); } break;
      case 'next': nextHand(); break;
      case 'minus': guess--; render(); break;
      case 'plus': guess++; render(); break;
      case 'submit': {
        const ok = guess === g.runningCount;
        S.checks++;
        if (ok) { S.right++; S.streak++; S.best = Math.max(S.best, S.streak); } else S.streak = 0;
        sheet = { type: 'result', ok, said: guess };
        guess = g.runningCount;
        save(); render();
        break;
      }
      case 'info': sheet = { type: 'info' }; render(); break;
      case 'tut': sheet = { type: 'tut', i: 0, score: 0, total: 0, k: 0 }; render(); break;
      case 'tutNext': if (sheet && sheet.type === 'tut' && sheet.i < TUT_LAST) { sheet.i++; render(); } break;
      case 'tutBack': if (sheet && sheet.type === 'tut' && sheet.i > 0) { sheet.i--; render(); } break;
      case 'tutAns': if (sheet && sheet.type === 'tut' && sheet.ans === null) { sheet.ans = +v; sheet.total++; if (+v === hiLo(sheet.card.r)) sheet.score++; render(); } break;
      case 'tutCard': if (sheet && sheet.type === 'tut') { newDrill(sheet); render(); } break;
      case 'tutDeal': if (sheet && sheet.type === 'tut' && sheet.k < WALK.length) { sheet.k++; render(); } break;
      case 'tutDone': S.tut = true; sheet = null; save(); if (!busy && (g.phase === 'bet' || g.phase === 'over')) level = 'learn'; render(); break;
      case 'close': sheet = null; render(); break;
    }
  });

  render();
})();
