# SNAKE – Classic Arcade

A modern, responsive, zero-dependency browser Snake game crafted with HTML5 Canvas, CSS3 custom properties, Vanilla ES6+ JavaScript, Web Audio API synthesis, and offline Progressive Web App (PWA) support. Designed to run directly from static files on GitHub Pages with no build step, backend server, or external CDN required.

---

## Features

- **Four Game Modes**
  - **Classic:** Traditional arcade Snake — wall and self-collisions end the run as speed progressively increases.
  - **Endless:** Seamless wrap-around board edges; only self-collision ends the run.
  - **Challenge:** Solid obstacles are introduced on Level 1 and increase progressively each level using BFS connectivity validation so layouts remain 100% playable.
  - **Time Attack:** 60-second active gameplay countdown with prominent timer feedback; collisions end the run immediately.
- **Three Difficulty Levels**
  - **Easy** (180 ms/step), **Normal** (130 ms/step, default), and **Hard** (85 ms/step).
  - Speed accelerates every 5 normal food items down to a 55 ms floor.
- **Scoring & Progression**
  - Normal food awards **+10 points** and grows the snake by 1 segment.
  - Golden bonus food spawns alongside normal food every 5 normal items, awards **+30 points**, and expires after **5 seconds of active gameplay** (frozen while paused).
  - Separate personal bests are saved for every Mode × Difficulty combination alongside lifetime statistics (games played, average score, total food eaten, total play time).
- **Three Visual Themes**
  - **Neon Arcade** (dark slate with luminous emerald accents), **Retro Classic** (monochrome LCD green with pixel geometry), and **Minimal Light** (clean neutral surface).
  - Non-hue visual distinctions: round apple normal food, pulsing 4-point star golden bonus food with radial timer, chamfered cross-hatched obstacles, and directional snake eyes.
- **Responsive Controls**
  - **Desktop:** Arrow keys / WASD, `Space` to pause/resume, `Esc` to pause or close menus, `Enter` to start/replay.
  - **Mobile & Tablet:** Smooth swipe gestures on the board (with scroll/overscroll lock) and a touch-friendly 44px+ directional pad supporting both portrait and short landscape orientations.
- **Synthesized Web Audio & Haptics**
  - Original Web Audio API sound effects (start, eat, bonus, level-up, UI click, game over, new high score, victory) and optional original chiptune background music.
  - Optional mobile vibration feedback where supported.
- **Offline-Ready & GitHub Pages Native**
  - Versioned `localStorage` persistence with graceful fallback for unavailable or corrupted storage.
  - Relative-path `manifest.webmanifest` and versioned `sw.js` service worker for offline play and installable PWA support.

---

## Technology Stack

- **HTML5** (semantic markup, ARIA live announcements, Canvas API)
- **CSS3** (CSS custom properties, Grid/Flexbox, `prefers-reduced-motion`, safe-area insets)
- **Vanilla JavaScript (ES6+ Modules)**
- **Web Audio API** (zero external audio files)
- **LocalStorage API** (versioned schema)
- **Service Worker & Web App Manifest** (offline caching & installability)

---

## Project Structure

```text
snake-game/
├── index.html
├── manifest.webmanifest
├── sw.js
├── .nojekyll
├── .gitignore
├── LICENSE
├── README.md
├── css/
│   └── style.css
├── js/
│   ├── main.js
│   ├── game.js
│   ├── controls.js
│   ├── audio.js
│   └── storage.js
└── assets/
    └── icons/
        ├── icon.svg
        ├── icon-maskable.svg
        ├── apple-touch-icon.png
        ├── icon-192.png
        ├── icon-512.png
        └── icon-maskable-512.png
```

---

## Gameplay Instructions

1. Select a **Game Mode** (*Classic*, *Endless*, *Challenge*, or *Time Attack*) and **Difficulty** (*Easy*, *Normal*, or *Hard*) on the Home screen.
2. Click **Play Game** (or press `Enter`).
3. Press any valid direction (`Arrow` / `WASD`), swipe on the board, tap a directional pad button, or click **Start** to begin moving.
4. Collect normal food (`+10 pts`) to grow and level up every 5 items. Grab the pulsing **Golden Bonus Star** (`+30 pts`) within 5 seconds before it vanishes.
5. Fill every playable cell on the 20×20 board to achieve **Victory**.

### Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `↑` / `W` | Move Up |
| `↓` / `S` | Move Down |
| `←` / `A` | Move Left |
| `→` / `D` | Move Right |
| `Space` | Pause / Resume (or Start when Ready) |
| `Escape` | Pause active run or close active modal |
| `Enter` | Start game or Play Again |

---

## Local Testing Instructions

Because the application uses native ES6 JavaScript modules (`<script type="module">`), serve the directory over a lightweight static HTTP server (opening `index.html` directly via `file://` may be blocked by browser CORS policies):

```bash
# Option 1: Python 3 (built-in on macOS/Linux)
python3 -m http.server 8080

# Option 2: Node.js npx serve
npx serve .

# Option 3: VS Code Live Server extension
# Right-click index.html -> "Open with Live Server"
```

Then visit `http://localhost:8080` in your browser.

---

## GitHub Pages Deployment Instructions

This repository is ready to publish directly from its root folder with **no build step**:

1. Push the project files to a GitHub repository (for example, `snake-game`).
2. Open the repository on GitHub and go to **Settings → Pages**.
3. Under **Build and deployment → Source**, select **Deploy from a branch**.
4. Select your default branch (`main`) and the **`/ (root)`** folder, then click **Save**.
5. Wait 1–2 minutes for GitHub Pages to publish. Your game will be live at:
   `https://<USERNAME>.github.io/<REPO-NAME>/`

All asset paths, manifest entries, and the Service Worker scope use relative `./` URLs and `.nojekyll` is included so subdirectory deployments work out of the box.

---

## Customisation Instructions

- **Themes & Colours:** Edit the CSS custom properties under `:root`, `[data-theme="retro"]`, and `[data-theme="light"]` in `css/style.css`. Canvas rendering reads those custom properties automatically.
- **Speed & Scoring Rules:** Adjust `GRID_SIZE`, `DIFFICULTY_CONFIG`, `FOOD_PER_LEVEL`, `NORMAL_FOOD_POINTS`, `BONUS_FOOD_POINTS`, `BONUS_DURATION_MS`, `TIME_ATTACK_DURATION_MS`, or `MIN_INTERVAL_MS` at the top of `js/game.js`.
- **Audio Synthesis:** Customise sound frequencies, waveforms, or background melody notes in `js/audio.js`.
- **PWA Cache Version:** When deploying updates, bump `CACHE_VERSION` in `sw.js` so returning users receive fresh cached files immediately.

---

## Browser Compatibility

- **Desktop:** Chrome 90+, Edge 90+, Firefox 90+, Safari 15+
- **Mobile:** Chrome for Android, Safari on iOS 15+, Samsung Internet
- **Graceful Degradation:**
  - Fullscreen toggle is hidden automatically on browsers without Fullscreen API support (e.g., iOS Safari).
  - Vibration toggle disables gracefully on devices without `navigator.vibrate`.
  - Audio degrades silently if Web Audio API is unavailable or muted.
  - Storage falls back to in-memory state if `localStorage` is blocked in strict privacy modes.

---

## Known Limitations

- Service workers require HTTPS (or `localhost`), so offline PWA caching is inactive when opened directly from `file://`.
- iOS Safari does not fire `beforeinstallprompt`; iOS users are instead shown a guided **Install on iOS** dialog using Safari's Share → Add to Home Screen flow.
- Local high scores and statistics are stored per browser/device and are not synced across devices.

---

## License

MIT License — see [LICENSE](./LICENSE) for details.
