# Square Force web app and pages

The Square Force web app and the public privacy, terms, help and account-deletion pages for the
Square Force apps, served by GitHub Pages at https://shahryar100979.github.io/square-force/.

- Web app: https://shahryar100979.github.io/square-force/
- Privacy: https://shahryar100979.github.io/square-force/privacy.html
- Terms: https://shahryar100979.github.io/square-force/terms.html
- Help: https://shahryar100979.github.io/square-force/support.html
- Delete account: https://shahryar100979.github.io/square-force/delete-account.html
- Page list: https://shahryar100979.github.io/square-force/policies.html

The App Store and Google Play link the four legal pages, so their addresses must not change.

## The web app

A static app with no build step: `index.html` loads `app/app.js` (Preact and htm, vendored in
`app/vendor/`). It works like the iPhone app: lessons, puzzles and Puzzle Rush, the practice
courses, Road to 2000+, game import from Chess.com and Lichess, game reviews, For you and Stats,
playing the computer and the video catalogue. Players sign in with the same Square Force account
(Supabase) as on iPhone and Android, and their learning progress syncs through the
`learning_progress` table (`app/sync.js`; the migration lives in the Android repository's
`backend/supabase/migrations`).

- Engine: Arasan 26.1 compiled to WebAssembly (`engine-src/`, built with Emscripten by
  `engine-src/build.sh` into `app/engine/`). It runs in a Web Worker in the browser.
  `node tools/check_engine.mjs` checks that a build judges positions right. After a change to how
  the engine judges, raise `REVIEW_VERSION` in `app/review.js`, so saved games are checked again.
- Content: `tools/build_app_data.py` builds lessons, puzzles and openings, and
  `tools/build_practice_data.py <path to square-force-ios/iOS/SquareForce>` builds the practice
  courses and Road to 2000+ into `app/data/` from the iPhone app's catalogues. Rebuild after the
  app's content changes. The video catalogue in `app/data/watch/` is copied from
  `learning/catalogs/` in the iPhone app.
- Notices for bundled code and content are in `app/LICENSES.txt`.

To try it locally, serve the folder and open http://127.0.0.1:8765/:

    python3 -m http.server 8765 --bind 127.0.0.1

On `localhost` and `127.0.0.1` the app can use a stand-in account and database kept in the
browser (`app/fixture.js`), so sign-in, Pro and sync can be tested without the real backend.

## Legal pages

The legal pages are edited here. `tools/build_pages.py` can rebuild them from the old website's
`public/` folder; it writes the page list to `policies.html` and points links from the old
website's app at this web app. Keep the text in line with the in-app privacy pages on iOS and
Android.

## Publishing

GitHub Pages publishes the `gh-pages` branch. After changes are merged into `main`:

    git push origin main main:gh-pages

The live site updates within a minute or two.
