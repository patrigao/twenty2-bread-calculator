# twenty2 · Salt Bread Bake Planner

An interactive web app for calculating scaled salt bread ingredient weights and parallel backward-scheduled baking timelines from a target batch size and finish time.

## Features

- **70g Salt Bread Dough Calculator**: Scales the exact 70g dough formula (bread flour, cake flour, sugar, salt, yeast, unsalted butter, cold milk, dough conditioner) plus **12.5g salted butter core** per bread, optional Baker's %, weight rounding (`1g` / `0.1g` / `Exact`), and optional **mixer batch splitting**.
- **All Flavor Variations**:
  - **Original** (plain salt bread)
  - **Cream Flavors** (*per bread*, combined into a single whipped cream base bowl + per-flavor fold-in weights): **Hojicha**, **Cookie Butter**, **Ube**, **Black Sesame**, **Milk Cream**
  - **Specialty / Savory Flavors** (editable per-bread amounts): **Corn**, **Egg Sando**, **EBTB**
  - Add custom flavors or edit any ingredient anytime.
- **Parallel Backward-Scheduling Timeline & Gantt Chart**:
  - Works backward from your **Target Finish Date & Time** (default **5:00 PM**) to show exact **Start Mixing** and **Oven Bake** times (including day-before labels for overnight bakes).
  - **Fresh-Original Split-Wave Baking**: Delays **Original** breads to bake last (overlapping with filling & packing flavored breads, finishing right before final packing) **only for full pure-Original trays**. Any Original breads that share a tray with flavored breads bake early enough for the flavored breads to cool.
  - Models **parallel / overlapping tracks** — **Oven Preheat** overlapping the end of **Final Proof**, **Whipping Cream** (`45m`) overlapping **Flavored Baking & Cooling**, and **Original Baking** overlapping **Filling & Packing Flavored**.
  - Scales **Shaping**, **Baking** (full-tray optimizer combining 9- and 12-bread trays to minimize total trays and eliminate unfilled trays, with optional auto-buffering and tray-by-tray oven round times), **Filling**, and **Packing** dynamically based on batch size.
  - Supports **Same-Day** (100% yeast, 73°F baseline with optional temp/yeast proof auto-scaling), **Overnight** (25% yeast cold proof + morning warm-up), and **Custom** fermentation modes.
- **Fully Configurable & Offline-Ready**: Every recipe, flavor, equipment setting, and step timing/scaling rule can be customized and saved in `localStorage` (with JSON export/import, clipboard bake sheet copy, and print stylesheet). Zero build step required — deploy directly to GitHub Pages.

## Running Locally

Because the app uses native ES Modules (`<script type="module">`), serve the folder with any static HTTP server (or enable GitHub Pages on the `main` branch):

```bash
# Example with Python, Node, or VS Code Live Server
npx serve .
```

Then open `index.html` in your browser. To run the calculation verification suite, open `tests/verify.html`.
