# Count: blackjack and Hi-Lo card counting trainer

A static site (plain HTML, CSS and JavaScript, no build step) that runs in any phone browser.

- **Play** is regular single-player blackjack.
- **Count** has an optional 7-step tutorial (tap "New to counting? Take the tutorial", or the ? button) and teaches the Hi-Lo system in three levels: Learn (tags and count shown), Practice (count hidden, quizzed after each hand with a breakdown) and Test (no help; 15 correct in a row means you're ready).

Rules: 6 decks, dealer stands on all 17s, blackjack pays 3:2, double on any two cards (also after a split), split up to 4 hands, split aces get one card each, insurance offered on a dealer ace (pays 2:1), no surrender, reshuffle at 75% penetration.

**Show tip** (Count mode, Learn and Practice) explains what the count means for the current decision: hit, stand, double, split or insurance. It uses the standard "Illustrious 18" count-based play changes. In Learn it uses your live true count; in Practice it shows the rule without revealing your count.

## Deploy: GitHub to Cloudflare Pages

1. Create a GitHub repo and push this folder to it.
2. Cloudflare dashboard: Workers & Pages, Create, Pages, Connect to Git, choose the repo.
3. Build settings:
   - Framework preset: **None**
   - Build command: **leave empty**
   - Build output directory: **public**
4. Save and Deploy. Every push to `main` redeploys.

On Android Chrome, open the site, tap the menu, and choose **Add to Home screen**.

## Run locally

Open `public/index.html` in a browser, or serve it:

    npx serve public

## Tests

    npm install
    npm test

`tests/engine.test.js` covers the rules (payouts, dealer behaviour, double, split, insurance, count-based advice, counting, a 3000-round fuzz test).
`tests/ui.test.js` loads the real page in jsdom and taps through every mode.

## Layout

    public/engine.js   game rules, Hi-Lo, basic strategy (no DOM)
    public/app.js      interface
    public/style.css   styles
    public/index.html  page
