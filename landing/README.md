# CAVS SDKs — landing site

The static landing site for the CAVS SDKs, served via **GitHub Pages** from this
folder. It is fully self-contained (no build step): HTML pages plus
`assets/styles.css` and `assets/app.js`, with Google Fonts loaded over the network.

Pages: `index.html` (Home), `python.html`, `typescript.html`, `github-action.html`,
`docs.html`. Each shares the nav (with a light/dark toggle persisted in
`localStorage`) and footer.

## Preview locally

```bash
cd landing
python3 -m http.server 8000
# open http://localhost:8000
```

## Deploy

GitHub Pages is configured to serve this directory. `.nojekyll` disables Jekyll so
files are served as-is.
