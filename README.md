# Moneta website (Astro)

Marketing site source. The built output is deployed to the root of the
`gh-pages` branch, alongside the web app (`app.html` + `assets/`), which is
not part of this project.

## Develop

    npm install
    npm run dev

## Build & deploy

    npm run build
    # copy dist/*.html and dist/robots.txt to the root of the gh-pages
    # branch (in the main money-app checkout), then commit and push there.
