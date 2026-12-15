# Square Force pages

Public privacy, terms, help and account-deletion pages for the Square Force apps,
served by GitHub Pages at https://shahryar100979.github.io/square-force/.

- Privacy: https://shahryar100979.github.io/square-force/privacy.html
- Terms: https://shahryar100979.github.io/square-force/terms.html
- Help: https://shahryar100979.github.io/square-force/support.html
- Delete account: https://shahryar100979.github.io/square-force/delete-account.html

## Updating

The text is written in the website repository (`square-force-website`, `public/*.html`),
which stays the single source and must agree with the in-app privacy pages on iOS and
Android. After changing it there, rebuild these pages, commit, and push to both branches (GitHub Pages publishes `gh-pages`):

    python3 -I tools/build_pages.py /path/to/Website/public .
    git push origin main main:gh-pages

The build drops website analytics, makes paths relative and sends web-app-only links
(Plans, Account, licence notices) to the main website. The live pages update within a minute or two.
