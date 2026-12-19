# Aureole

A web app for watching your own movies, shows and live TV, alone or together.

<img src="docs/screenshots/watch-room.webp" alt="A watch room: three people in voice chat and text chat beside the film">

## What it does

- **Library**: movies and shows with posters, trailers, every episode, and a "Continue watching" row for each account.
- **Player**: resumes 5 seconds before you stopped, switches audio and subtitle tracks, and steps quality down when the connection slows. Subtitle timing can be nudged while watching, and the fix is saved for everyone.
- **Watch rooms**: the whole room plays, pauses and seeks together, with text chat, reactions and voice. The film gets quieter while someone talks. Invite by link or QR code; guests join with just a name, and the host can require approval.
- **Live TV**: channels with a programme guide.
- **Discover**: browse a wider catalog, tune your taste, or describe what you feel like watching.
- **Accounts**: sign in with a six-digit code sent by email, with no passwords. The super admin chooses what each account may use and its highest picture quality.
- **Phones and languages**: phone layouts, installable on the home screen, in Vietnamese and English.

Discovery, live TV, voice, subtitle translation and downloads appear only when
the server has them set up and the account is allowed to use them.

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/home.webp" alt="Home: a featured title, Continue watching and streaming services"><br><sub><b>Home</b>: pick up where you stopped</sub></td>
    <td width="50%"><img src="docs/screenshots/movie.webp" alt="Movie page with Resume, Start over, Watch together and file details"><br><sub><b>Movie page</b>: resume, start over or watch together</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/player.webp" alt="Player with the saved time and the quality menu"><br><sub><b>Player</b>: quality follows the connection</sub></td>
    <td><img src="docs/screenshots/live-tv.webp" alt="Live TV channels with what is on now and next"><br><sub><b>Live TV</b>: what is on now and next</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/phone-home.webp" width="30%" alt="Home on a phone">
  <img src="docs/screenshots/phone-movie.webp" width="30%" alt="Movie page on a phone">
  <img src="docs/screenshots/phone-room.webp" width="30%" alt="Watch room with voice and chat on a phone">
</p>

<sub>Taken from the running app with sample accounts. The film in the player and
the room is <a href="https://durian.blender.org/">Sintel</a>, © Blender Foundation, CC BY 3.0.
Other posters, artwork and logos belong to their owners.</sub>

## About the code

Aureole is the web app for the Vanguard streaming server. It is built in the
`aureole/` folder of the Vanguard repository and published on its own at
[github.com/thewind121212/aureole](https://github.com/thewind121212/aureole).
Inside Vanguard, read `docs/frontend-integration.md` before adding anything
that talks to the server.

React 19, TypeScript, Vite and SCSS modules, with zustand for shared state,
hls.js for playback and LiveKit for voice. Icons come from `lucide-react` and
fonts (Outfit, Inter and Oswald) are bundled with `@fontsource`. Some trailers
play from YouTube, and voice connects to the server's LiveKit address;
everything else goes through the Vanguard server.

## Run it

```sh
npm install
npm run build      # writes dist/, which the backend serves at /
npm run dev        # http://localhost:5173/ against a running backend
npm run typecheck
npm test           # unit tests
```

The backend serves `dist/` at `http://<host>:8080/` (`AUREOLE_DIR`, default
`./aureole/dist` from the repository root). A new build shows up on the next
page load; the backend does not need a restart. Files under `assets/` have
hashed names and are cached for a year; every other path is checked again
each time, so a new build is never hidden behind an old `index.html`.

`npm run dev` proxies `/api`, `/hls` and `/health` to `AUREOLE_BACKEND`
(default `http://127.0.0.1:8080`). Keep `changeOrigin: false` in
`vite.config.ts`, or every POST, PUT and DELETE fails the backend's
cross-site check with 403.

## Layout

```text
src/
├── api/            contract.ts (what the app may call), http.ts (fetch + errors),
│                   httpApi.ts, types.ts (mirrors dto.rs)
├── app/            router, paths (every in-app URL), current user context,
│                   RequireAccount (sends to sign-in)
├── components/
│   ├── ui/         Button, IconButton, Badge, ChoiceGroup, SectionHeader, ...
│   ├── media/      PosterArt, MediaCard, ContinueCard, MediaRail, cardModels
│   ├── layout/     AppShell, Navbar, Footer, AccountMenu
│   └── feedback/   Notice, FullPageLoader
├── hooks/          useAsync, useLibrary, useScrollRail
├── lib/            library.ts (HolyArrs details first, else show, episode,
│                   year and quality from file names), format, art, dom
├── pages/          account/ (email sign-in, settings), admin/ (accounts,
│                   permissions, active streams), home/, browse/ (Movies,
│                   TV Shows), explore/ (wider catalog, streaming services),
│                   search/, movie/, show/, person/, live/ (Live TV),
│                   queue/ (status), rooms/ (watch rooms, chat, voice, friends),
│                   watch/ (the player, loaded only when something plays)
└── styles/         abstracts/ (tokens, functions, mixins) and base.scss
```

## Styles

- Every color, size, radius, shadow and timing lives in
  `styles/abstracts/_tokens.scss`. `base.scss` writes them out as CSS custom
  properties.
- Components read tokens through `color("accent")`, `space(2, 4)`,
  `radius("lg")`, `font-size("sm")` and friends. An unknown key stops the
  build with the list of valid ones.
- Repeated patterns are mixins: `container`, `heading`, `eyebrow`, `muted`,
  `surface`, `glow-on-hover`, `scroll-row`, `line-clamp`, `focus-ring`,
  `transition`, `respond`.
- `vite.config.ts` injects the abstracts into every `.scss` file, so a module
  never imports them. Only Sass values, functions and mixins may go in
  `abstracts/`; anything that prints CSS would be copied into every module.
- Each component keeps its own `*.module.scss` with camelCase class names,
  read as `styles.artLink` from TypeScript.

## Rules that come from the backend

- Add a method to `api/contract.ts` only for a route that exists in
  `crates/movie-api/src/router.rs`.
- Posters, backgrounds, logos, episode pictures and descriptions come from
  HolyArrs through the backend (`/api/titles`, the extra fields on
  `/api/movies`, pictures at `/api/artwork/...`). Any of it can be missing:
  `PosterArt` then draws art from the title, and `lib/library.ts` reads the
  show, episode, year and quality from the file name.
- The player keeps the backend's rules in `pages/watch/playback.ts`: a small
  hls.js buffer (the server holds only a few segments in RAM), a new session
  after a pause longer than 25 s, H.264 when the browser cannot decode the
  copied HEVC, and a quality step down after a 3 s stall.
- Admin controls are hidden unless `role` is `super_admin`. That is
  cosmetic; the server enforces it.
