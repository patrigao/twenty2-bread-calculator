# twenty2 · Salt Bread Bake Planner

An interactive web app for calculating scaled salt bread ingredient weights and parallel backward-scheduled baking timelines from a target batch size and finish time.

## Features

- **70g Salt Bread Dough Calculator**: Scales the exact 70g dough formula (bread flour, cake flour, sugar, salt, yeast, unsalted butter, cold milk, dough conditioner) plus **12.5g salted butter core** per bread, optional Baker's %, weight rounding (`1g` / `0.1g` / `Exact`), and optional **mixer batch splitting**.
- **All Flavor Variations**:
  - **Original** (plain salt bread)
  - **Cream Flavors** (*per bread*, combined into a single whipped cream base bowl + per-flavor fold-in weights): **Hojicha**, **Cookie Butter**, **Ube**, **Black Sesame**, **Milk Cream**
  - **Specialty / Savory Flavors** (editable per-bread amounts): **Corn**, **Egg Sando**, **EBTB**
  - Add custom flavors or edit any ingredient anytime.
- **Per-Day History & Immutable Recipe Snapshots**:
  - Each bake day saves separately to **`data/days/YYYY-MM-DD.json`** on disk (and `localStorage` fallback), capturing a complete **recipe & timing snapshot** alongside that day's flavor menu and order boxes.
  - Switch to any historical day to view its exact schedule, ingredients, and **Day's Recipe Reference** (highlighting any ingredients or timings that changed in your master recipes since that bake), or clone a past day to a new date.
- **Day's Flavor Menu, Hotplate PDF / CSV Import & Foldable Order Boxes (4-Pack & 6-Pack)**:
  - Upload a **Hotplate Order Tickets PDF** (`Import PDF / CSV`) to automatically extract customer names, order numbers, PST pickup times, 4-pack/6-pack box sizes, and **all individual flavor modifiers** (with fuzzy matching like `mentaiko nori (savory)` → `Mentaiko`), or upload a Hotplate Orders CSV.
  - Pick the day's flavor menu above the order boxes so unselected flavors stay hidden inside box cards.
  - Fold/expand the **Order Boxes** section anytime while keeping total counts, trays, and flavor totals visible.
  - Track each customer **box of 4 or 6 breads** with a custom name, pickup time (defaults to **5:00 PM PST**, overridable per box), and exact mix of individual breads, automatically grouped into multi-pickup waves with **zero oven collisions**.
- **Parallel Backward-Scheduling Timeline & Gantt Chart**:
  - Works backward from your pickup time(s) (default **5:00 PM**) to show exact **Start Mixing** and **Oven Bake** times (including day-before labels for overnight bakes).
  - **Fresh-Original Split-Wave Baking**: Delays **Original** breads to bake last (overlapping with filling & packing flavored breads, finishing right before final packing) **only for full pure-Original trays**. Any Original breads that share a tray with flavored breads bake early enough for the flavored breads to cool (`1h` default).
  - Models **parallel / overlapping tracks** — **Oven Preheat** overlapping the end of **Final Proof**, **Whipping Cream** (`45m`) overlapping **Flavored Baking & Cooling**, and **Original Baking** overlapping **Filling & Packing Flavored**.
  - Scales **Shaping**, **Baking** (full-tray optimizer combining 9- and 12-bread trays to minimize total trays and eliminate unfilled trays, with optional auto-buffering and tray-by-tray oven round times), **Filling**, and **Packing** dynamically based on batch size.
  - Supports **Same-Day** (100% yeast, 73°F baseline with optional temp/yeast proof auto-scaling), **Overnight** (25% yeast cold proof + morning warm-up), and **Custom** fermentation modes.
- **Fully Configurable & Offline-Ready**: Every recipe, flavor, equipment setting, and step timing/scaling rule can be customized and saved in `localStorage` (with JSON export/import, clipboard bake sheet copy, and print stylesheet). Zero build step required — deploy directly to GitHub Pages.

## Running Locally & Over Home Wi-Fi (with Disk Persistence)

Double-click **`start-server.bat`** (or run `powershell -ExecutionPolicy Bypass -File .\server.ps1` from this folder):

- Serves the app on **this computer** at `http://localhost:8765` and on **other devices on the same Wi-Fi** at `http://<your-PC-LAN-IP>:8765` (printed when the server starts).
- Automatically saves all recipes, custom flavors, batch counts, and timing settings directly to **`data/state.json`** on disk so every device on your Wi-Fi stays in sync!
- If other Wi-Fi devices cannot connect, allow TCP port `8765` in Windows Defender Firewall (run once in an Administrator PowerShell):

```powershell
New-NetFirewallRule -DisplayName "twenty2 Bread Planner (TCP 8765)" -Direction Inbound -Protocol TCP -LocalPort 8765 -Action Allow
```

### Static Hosting (GitHub Pages)

Because the app uses native ES Modules (`<script type="module">`) and gracefully falls back to `localStorage` when `/api/state` is unavailable, it also runs directly on GitHub Pages with zero build step. To run the calculation verification suite, open `tests/verify.html`.
