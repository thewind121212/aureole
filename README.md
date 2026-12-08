# Aureole

The web app for the Vanguard streaming server. It is built in the `aureole/`
folder of the Vanguard repository and published on its own at
[github.com/thewind121212/aureole](https://github.com/thewind121212/aureole).
Inside Vanguard, read `docs/frontend-integration.md` before adding anything
that talks to the server.

React 19, TypeScript, Vite and SCSS modules. Icons from `lucide-react`, fonts
(Outfit and Inter) bundled with `@fontsource`, so the app makes no outside
requests.

## Run it

```sh
npm install
npm run build      # writes dist/, which the backend serves at /
npm run dev        # http://localhost:5173/ against a running backend
npm run typecheck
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
│                   RequireAccount (sends to sign-in or choose-password)
├── components/
│   ├── ui/         Button, IconButton, Badge, ChoiceGroup, SectionHeader, ...
│   ├── media/      PosterArt, MediaCard, ContinueCard, MediaRail, cardModels
│   ├── layout/     AppShell, Navbar, Footer, AccountMenu
│   └── feedback/   Notice, FullPageLoader
├── hooks/          useAsync, useLibrary, useScrollRail
├── lib/            library.ts (HolyArrs details first, else show, episode,
│                   year and quality from file names), format, art, dom
├── pages/          account/ (sign-in, choose password), admin/ (accounts,
│                   active streams, library rescan), home/, browse/ (Movies,
│                   TV Shows), movie/ (movie details), show/ (one show and its
│                   episodes), watch/ (the player, loaded only when something plays)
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
