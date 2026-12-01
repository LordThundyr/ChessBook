# Chess Openings DB - web app (PWA)

Static files only: no server code. Host the folder once on any HTTPS static host, install it from the phone's browser,
and from then on it runs from the phone (works offline for anything already looked up).

## 1. Add your piece images
Copy the 12 SVGs from `Piece Images\CBurnett` into the `pieces` folder (names must be `wK.svg` ... `bP.svg`, exactly).

## 2. Try it on your PC first (optional)
    cd ChessOpeningsWeb
    python -m http.server 8000
Open http://localhost:8000 (service workers work on localhost). A phone cannot install it from your PC's http:// address.

## 3. Put it online (HTTPS is required for install + offline)
GitHub Pages (free): create a public repository, upload the *contents* of this folder (index.html must be at the top
level), then Settings -> Pages -> Deploy from a branch -> main / (root). Your address is
https://YOUR-NAME.github.io/REPO-NAME/ after about a minute.
Netlify Drop (drag the folder onto app.netlify.com/drop) or Cloudflare Pages also work.
Nothing secret is in the files: your Lichess token is only ever stored on each device.

## 4. Install
Android (Chrome): open the address -> menu (three dots) -> Install app (or Add to Home screen) -> Install.
iPhone/iPad (Safari): open the address -> Share button -> Add to Home Screen -> Add.
Open the app from the new home-screen icon. On iPhone, the home-screen app has its own storage, separate from Safari,
so do the next step inside the installed app.

## 5. First run
Tap "Lichess token" and paste your token (lichess.org -> Preferences -> API access tokens, no permissions needed).
Test offline: turn on airplane mode and open the app; positions you have already viewed still work.

## Updating
Upload the changed files and change `CACHE = "chess-openings-v1"` in `sw.js` to v2, v3 ... Phones fetch the update in the
background; close and reopen the app to see it.

## Backup / moving data
Export saves the whole database as a .json file (on iPhone use Save to Files in the share sheet); Import merges one in.
