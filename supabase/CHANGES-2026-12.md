# Database changes (Dec 2026) — already applied to the "Rommana App" Supabase project

Applied migrations (see Supabase → Database → Migrations):
- bar_drinks_stockcount_shiftnotes — recipes.show_on_bar / sizes / bar_notes / display_order,
  recipe_ingredients.size_label, drink_logs table, make_drink / undo_drink / record_stock_count
  functions, shift notes readable by all active staff, staff can write production + inventory logs
- recipe_ingredients_unique_per_size — the same item can appear once per size
- seed_draft_drinks_and_weekly_checklist — 9 starter drinks (hidden from the bar until checked)
  and a "Weekly Deep Clean & Stock Check" checklist
- fix_move_stock_units / move_stock_container_units / production_rpcs — one shared stock
  function (_move_stock) used by drinks, production and reversals. Stock is always stored in the
  item's own unit; items counted in bags/boxes use package_size to convert. produce_recipe now also
  ADDS the finished prep batch (e.g. +20 Manaeesh Dough) to stock.
- author_names_on_notes_and_sop_logs — first names saved on shift notes and checklist completions
- lock_down_new_function_grants
- catering_manual_orders — source / total_amount / deposit_amount columns, item unit_price,
  trigger that keeps client_* and customer_* columns in sync and fills required fields
  (fixes Square import, which could not save), any active staff can add/update orders
- new_signups_need_approval — new accounts start inactive until an admin switches them on
- sop_sections_started_at_handover — sop_tasks.section / help_text, sop_logs.started_at, and a trigger that
  turns checklist completion notes into shift notes (closing → "handover")
- load_rommana_checklists_dec2026 — new Opening (21 steps), Closing (30), Bathroom Check, Mid-Shift Reset;
  old test Opening/Closing lists and old Bathroom Cleaning set inactive (history kept)
- drink_display_amounts — recipe_ingredients.display_amount (what baristas see, e.g. "2 pumps") and
  deduct_stock (false = shown but not taken off stock)
- drink_menu_loader_and_new_items — 13 new stock items for drinks (syrups, lemonade base, tahini, mint, teas…)
  and the 29-drink menu from Rommana's specs; replaced starter drafts set inactive
- drink_menu_round2_from_canva — Espresso, Canadiano, Cappuccino, Caramel Latte, Vanilla/Lavender Matcha,
  Green Tea, Rommana & Akka refreshers (Lemonade / Red Bull)
- drink_photos — recipes.image_url + public "drink-photos" storage bucket (managers upload)
- Bar is now recipe cards only: "Made it" removed, drinks no longer change stock
- kitchen_recipes_loader_and_items — 24 new stock items for the kitchen; Log a batch skips "shown only" lines;
  42 kitchen recipes loaded from "Ops app upload recipes" (17 existing updated, 25 added, incl. 11 new prep batches)
- stock_containers_tare — stock_containers (name, empty weight in g) + inventory_items.container_id
- stock_sections_and_cleanup — inventory_items.stock_group (15 sections), fixed miscategorised items, tidied item names
- menu_cost_analysis / simple_item_prices — recipes.size_prices, cost functions (menu_cost_report, recipe_cost_lines), "I pay $X for Y unit" item prices that set cost_per_unit; Akawi price fixed to per block

## monthly_expenses_overhead
- `monthly_expenses` (name, amount, kind wages|overhead|ingredients, sort_order) — managers only. Seeded: Rent 5000, Wages 5000, Stock 2000, plus empty lines for utilities, internet, POS, devices, insurance, cleaning, repairs.
- `cost_settings` (single row id=1, monthly_sales) — managers only.
- Costs page shares wages + overhead out by price: share = price × (monthly wages or overhead ÷ monthly sales).

## stock_units_cleanup
- is_container_unit / unit_group understand sleeve, case, carton, jug, block, bunch, tub, roll, pack, can, bottle (+ plurals).
- set_cost_from_price also recalculates when unit or pack size changes.
- Units fixed (stock converted): tea bags, creamer (pc), half & half / whipping cream (carton 1 L), milk (jug 4 L), evaporated milk (can 354 ml), condensed milk (can 396 g), sparkling water (can 355 ml, $15.99/24), eshta (can), akawi (block 920 g), butter (block 454 g), cream cheese & nutella (tub 3 kg), sugar/flour/semolina/yogurt/tomato/mozzarella/olives (kg), syrups/purées/sauces/oils (bottle or jug with size), paper towels/toilet paper/parchment/wax/grease-proof (roll), napkins (pack).
- Removed meaningless pack sizes on items not counted in packs. All costs recomputed.

## supplier_price_scan_2026_12_07
- Supplier "Costco" renamed "Costco Business"; items on "Wholesale" moved to "Wholesale Club".
- Prices + source set for ~105 items from Costco Business Centre, Wholesale Club (Forwell Creek) and A1 Cash & Carry online prices (Dec 7 2026), cheapest per unit.
- Cups/lids now counted in sleeves (A1: 50 cups / 100 flat lids / 250 portion lids). Eska = case of 24.
- Deli meats now kg ($/kg at A1); sandwiches use 50 g (2 slices), sumac chicken salad 150 g.

## item_buy_packs
- RPC item_buy_packs(): for each item, how many counting units one purchase pack gives (e.g. Costco 500 cups = 20 bags of 25), plus the price. Used by the order list.

## purchases_and_receipts
- purchases (store, date, subtotal/tax/total, payment, receipt photo path, draft|saved) and purchase_lines (description, stock item, category, qty, unit, paid, update_price, add_to_stock). Managers only (RLS).
- Private storage bucket `receipts`, managers only.
- save_purchase(id): marks saved; for ticked lines sets the item's price (+ source) and/or adds the quantity to stock (inventory_logs action 'purchase').
- /api/receipts/scan reads the photo with Vercel AI Gateway (model anthropic/claude-haiku-5.5, override with RECEIPT_MODEL env).

## purchase_tax_tracking
- suppliers.charges_hst (Hale = false) and suppliers.hst_number; purchases.hst_number.
- Scanner reads the store's GST/HST number, saves it on the store, and sets HST to 0 for stores that don't charge it.

## daily_push_tips (+v2)
- daily_push(date): staff-readable selling tips — upsize (cups), drink of the day, add-on food ≤$8, tea pots for groups, use up prep batches in stock, go easy on items whose (non-packaging) ingredients are low. Ranked by contribution = price×0.974 − ingredients; rotates daily.

## waste_reasons_and_log_waste
- waste_reason enum: added made_incorrectly, customer_remake, quality_issue, end_of_day (the Log waste page used these and saving failed).
- log_waste(item, qty, unit, reason, notes): logs waste in the item's own unit (converts e.g. 500 ml → 0.125 jug) and takes it off stock (inventory_logs action 'waste').

## item_unit_costs_rpc
- refresh_prep_costs(): sets made-in-house items' cost_per_unit from their recipe (they had gone stale).
- item_unit_costs(): real cost per counting unit for every item; used by Edit recipes.

## cost_settings sales levels
- cost_settings.low_sales and goal_sales added (slow $10k, typical $12.5k, goal $25k).

## Square sales sync (2026-12-08)
- Tables: `square_sales_lines` (one row per sold line, net = gross − discounts, before tax), `square_item_map` (Square item/variation/option → recipe + size, or "not a recipe"), `square_sync_state`, `app_secret_hashes`.
- Functions: `square_ingest(secret, lines, last_closed_at)` (called by `/api/square/sync-sales`, checks the SHA-256 of `SQUARE_SYNC_SECRET`), `square_sync_info`, `_square_match`, `_square_size`, `_square_rematch`, `_square_apply_stock`, manager RPCs `save_square_match`, `square_sales_summary`, `square_unmatched`.
- Stock: only sales closed after `square_sync_state.stock_from` (go-live) are taken out of stock. Drinks deduct their recipe for the size; per-piece items deduct recipe ÷ yield; recipes with a logged batch in the last 60 days and tray/cake/batch yields are skipped (counted at production). Refunds are not added back.
- Schedule: pg_cron job `square-sales-sync` calls the route every 30 min during the day; Vercel cron once a day as a backup. The route skips if it ran in the last 10 min.
- ~120 Square item/option combinations pre-matched to recipes.

## Recipe scaling (2026-12-12)
- `recipes.pan_size` (key from `lib/pans.ts`): the tray 1 batch is made in. Set: Basboosa Coconut, Tahini Brownie, Carrot Cake → quarter tray; Basque Cheesecake → 8" round.
## Catering & wholesale costs (2026-12-13)
- New `recipe_type` value `wholesale`.
- `_item_unit_cost` now follows any active recipe that has an output item (not only prep batches), so recipes can be used inside platters.
- Building-block recipes got a "(made)" output item in stock group "Not counted": Egg Croissant, Gaza/Yaffa Sandwich, Pistachio/Chocolate/Zaatar Croissant, Zaatar/Cheese Manaeesh, Fattoush, Rommana Salad, Sumac Chicken Salad, Basque & Biscoff Cheesecake, Basboosa Coconut, Yansoonia Half Tray, Layali Libnan.
- 14 catering recipes from the Square "Catering" category (platters, catering salads, cakes, dessert trays), matched to their Square items.

## Labour by time for catering & wholesale (2026-12-13)
- `recipes.labour_minutes` (hands-on minutes per item; set to 30 for all catering & wholesale recipes) and `cost_settings.hourly_wage` (17.95 = Ontario minimum wage from Oct 2026).
- Costs page: Catering & Wholesale tabs charge labour = minutes × hourly wage and no rent/overhead share. Wholesale has no card fee.

## Wholesale (B2B) section (2026-12-13)
- Tables (managers only): `wholesale_customers` (stage: lead → sample_sent → quoted → active / paused / lost, frequency, discount %, follow-up & next delivery dates), `wholesale_customer_prices` (special price per product), `wholesale_samples`, `wholesale_quotes` + `wholesale_quote_lines` (numbered from 1001), `wholesale_standing_items` (regular order), `wholesale_orders` + `wholesale_order_lines`.
- RPCs: `accept_wholesale_quote(quote)` (quote → regular order + their prices, customer active), `create_wholesale_order(customer, date)` (delivery from the regular order at their prices; moves next_delivery on by the frequency).
- Pages: /wholesale (Customers, Deliveries, Price list), /wholesale/[id], /wholesale/quote/[id] (printable). Wholesale tab removed from Costs.

## Events & booths (2026-12-14)
- Tables (managers only): `booth_events`, `booth_event_costs`, `booth_event_items` (menu item + size or custom, price, expected qty), `booth_event_supplies` (packing list). Named booth_* because an old, unused `events` table (coffee-cart bookings) already exists.
- RPC `booth_event_square_sales(event)`: Square sales on the event dates at locations other than the café (e.g. "Festivals").
- Pages: /events (upcoming & past), /events/[id] (costs, menu, break-even, packing list, results).

## Event prep & schedule (2026-12-14)
- `booth_event_item_parts` (what goes into one event item: recipe pieces or stock items such as packaging), `booth_event_tasks` (prep/baking schedule), `booth_events.extra_pct` (extra to make, default 10%).

## Piece sizes for catering & events (2×2 in etc.)
- `lib/pans.ts`: tray dimensions, `PIECE_SIZES` (1½, 2, 2½, 3 in), `piecesPerPan()` and `cutPlan()` – a quarter tray (9×13) cuts 24 at 2×2 (4 × 6), a half tray 54, a full tray 117.
- Kitchen scaler, "How many pieces": pick a piece size for tray recipes; batches/trays are worked out from what one tray cuts at that size.
- Events → Prep & schedule: each recipe part can be set to a piece size; batches, shopping list and cost per box follow it.
- DB: `booth_event_item_parts.piece_size numeric` (inches, null = recipe's own pieces).
- New recipes: Qizha Tray, Black Sesame Paste (house), Date Makrouta Tray, Jam Mabrousheh Tray, Strawberry Jam (house), Dahdah Tray; stock: Semolina #3 (20 kg $36.69) split from Fine Semolina #401.

## Wholesale & catering desserts costed by the tray, not by pieces
- New units for a made item in a recipe: `quarter tray`, `half tray`, `full tray`, `batch`, `cake` → that many batches of the recipe that makes it (tray area vs. the recipe's pan). DB `_made_batches()` + `_recipe_cost()`; TS `madeBatches()` in lib/pans.ts (Edit recipes cost preview, Events prep).
- Wholesale/catering dessert trays switched to these units (Basboosa, Basque, Biscoff, Carrot Cake, Milk Cake, Tahini Brownie, Yansoonia). Fixes Carrot Cake wholesale, which was costed as 1 piece. Labour stays by time (`labour_minutes`).
- Events: a recipe part can be counted by the quarter / half / full tray (`booth_event_item_parts.by_tray`).
- Yansoonia: one base recipe, "Yansoonia Quarter Tray" (24 pcs at 2×2); old Full Tray and 12inch hidden.

## Events: bake in whole trays
- "How much to make" shows tray recipes as whole trays (best size picked automatically: full trays once a full tray is needed), with a per-recipe Quarter/Half/Full choice saved on the event (`booth_events.tray_choices jsonb`). Shopping list and suggested schedule use the chosen trays ("Make Basboosa – 11 full trays").
- Cards instead of a wide table on phones.
- Search: ignore apostrophes; prep batches can be sold by the bottle (PR #34).

## Events: schedule built around a bake day
- `booth_events.bake_date` (defaults to the day before the event; RIS = Thu Dec 24) and `recipes.make_ahead_days` (dough/batter can be mixed N days ahead, set in Edit recipes).
- ✨ Suggest a schedule: pastes/jams/syrups/fillings up to 3 days before baking (within their shelf life); shopping 2 days before the first prep; doughs with make-ahead mixed the day(s) before; everything baked on bake day (split by day only if it won't keep to the last day); day-1 boxes cut & assembled on bake day, later days the evening before. Replaces the old suggested tasks.
- Shelf lives set: Basboosa 4, Yansoonia 5, simple syrups 14; cookie batches shelf 4, balls shaped 2 days ahead.

## Events: 📖 Recipes to follow
- New tab next to Prep & schedule: the schedule day by day, each task with its recipe scaled to what it makes (e.g. 9 full trays = 36 × the quarter-tray recipe, with amounts per tray), tick ingredients (saved on the device) and tick tasks done (shared).
- `booth_event_tasks.scale` / `tray` saved by ✨ Suggest.
- Suggest: menu items only taken from a batch (Biscoff Cookie = 1 from the batch) no longer get their own bake task; packing tasks say "Pack & label" unless a tray dessert needs cutting.

## Make-ahead by what makes it rise
- `recipes.make_ahead_type`: full (whole dough, fridge – baking powder only), dry_fat (dry mix + fat, no liquid – yeast stays asleep), dry (weigh the dry mix; batter on the day). Set: Dahdah & Makrouta dry_fat, Mabrousheh full, Qizha/Basboosa/Yansoonia dry, cookie batches full. Make-ahead notes added to those recipes; Dahdah/Makrouta steps updated.
- Schedule titles follow it ("Rub the fat into the dry mix … NO liquid yet", "Weigh the dry mix …", "Add the liquid, mix & bake …"). Edit recipes has the matching choice.

## Event schedule: times & durations
- `booth_event_tasks.start_time`, `est_minutes`; `booth_events.day_start` (default 08:00), `oven_full_trays` (default 2).
- ✨ Suggest estimates each task (shopping 2 h; prep by step times per pot/batch run; mixing by tray count; baking = oven loads × bake time; boxing ~1 min per dessert box) and lays them out one after another from the day's start. Each day shows the total and when it ends, in red over 12 h. Times and minutes can be edited per task; Recipes tab shows them.
- Bake times filled in: Basboosa 30, cookie batches 14.
- Bake earlier: per event and recipe ("Bake 1–3 days earlier", only offered when it still keeps to the last day), `booth_events.bake_offsets jsonb`. RIS: Makrouta & Mabrousheh baked Wed Dec 23.

## Qizha: yeast, no cocoa (tested Dec 15)
- Qizha Tray: cocoa and baking powder removed; 8 g active dry yeast bloomed in the warm water; new Yeast and Rise (45–60 min) steps; make-ahead note: dry mix + olive oil the day before, no yeast/water. $4.84 a quarter tray.
- Schedule estimates now add rise/rest step time before the oven.

## Prep vs order
- Stock → Need to order: items in "Prep (made in house)" are no longer listed (they're made, not ordered).
- Home page: new **To prep** card – house-made items at/below their reorder level, how much is left, how many batches to make (up to the full level), tap to open the recipe in Kitchen already set to that many batches (`/kitchen?recipe=<id>&batches=<n>`).
- Home "Low Stock" list and Stock tile count exclude prep items.
