# Word Tiles

A two-player word game for one shared phone, iPad or laptop.
Play: https://sumedhrasal.github.io/sturdy-fortnight/

## Playing
- Tick "Sitting face to face" (or press Face to face in the game) to give each player a rack on their own side.
- Drag a tile to the board, or tap a tile then a square. Tap a placed tile to take it back.
- Words are checked and scored before you press Play; invalid words cannot be played.
- Hint shows the top three words. Using it halves that turn's score (rounded up).
- The game ends when a player uses all tiles with the bag empty, after six turns in a row without a score, or when someone quits.

## Changing it
Plain HTML, CSS and JavaScript with no build step. Pushing to `main` updates the live page.

- `rules.js`: game rules, scoring and hints
- `ui.js`, `index.html`, `style.css`: the screen
- `words.txt`: ENABLE public-domain list plus missing two-letter words
- Tests: `npm test`
- Run locally: `python3 -m http.server`, then open http://localhost:8000
