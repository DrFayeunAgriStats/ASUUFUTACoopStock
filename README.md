# ASUU FUTA Cooperatives Stock

Static demonstration with 25 sample products. Changes are stored in the current browser. Staff and EXCO authentication and shared transaction storage are planned for operational use.

## Staff and EXCO pilot

Open **Staff / EXCO sign-in** from the demo. The pilot requires a dedicated Supabase project, with email/password enabled and public sign-up disabled. Apply the migration under `supabase/migrations` and set the project URL and **publishable key** in `coop-config.js`. Use the dashboard to provision individual Auth users and assign each user's UUID to `coop_private.accounts` with role `staff` or `exco` and their audit display name. Load approved products and quantities separately. The browser demo and its saved records are separate from the shared workspace.

Staff can look up current stock, record paid sales and receive stock, and see their own activity. EXCO can view all recorded activity and export reports with the recorded-by names. Credit sales, payment collection, returns and stock adjustments are demo-only in this version. No sample products or transactions are inserted into the shared database by the migration.

## Shop checkout

- Sign in as staff and open **Checkout**. Use a USB or Bluetooth scanner in keyboard mode, configured to send Enter after each code. Position the cursor in the scan field. A repeat scan increases the quantity. The cashier can also type a code or pick a product.
- Sign in as EXCO and open **Products → Edit barcode** to assign a code. Preserve leading zeroes. Use unique uppercase letters, digits and hyphens. The SKU is a fallback for products labelled with their SKU. Run the optional demo from **Sales → Checkout** and scan or type `GRC-001` to try the flow with sample stock.
- Choose **80 mm** or **58 mm**, then **Save and print receipt**. Select the installed thermal printer and matching paper size in the system print dialog. Sales can be reprinted from the Sales ledger, and queued receipts from the sync panel.
- Open the app and sign in while connected before a trading session. The signed-in tab can reload when offline after the service worker has installed. Each checkout is saved in the browser before printing. The online event starts sync, and **Sync sales** retries it manually. Sign in again when the cloud session expires or after closing the cashier tab. Use the same account, browser profile and address to recover queued sales. Keep the browser's site data.
- Start the pilot with one checkout device. Separate devices have separate cached stock and may sell the same remaining item during an outage. Supabase posts all items on a receipt together and uses the receipt ID to deduplicate retries. A stock or price conflict leaves the receipt in the queue with an error for EXCO to reconcile.
- Offline capture covers paid checkout sales. Stock receiving and management reports use the connected workspace.

## Hosting

- **Local shop computer:** Run `python serve-local.py` with Python 3 and open [the local checkout](http://localhost:8080/?workspace=1). The server binds to loopback and serves the app files. Each browser profile keeps its local queue and sends it to the configured Supabase project when connected.
- **Cloud:** Deploy this repository to the existing Vercel project. `vercel.json` builds the static app. Apply the checkout migration to the existing cooperative Supabase database before enabling staff checkout. Open the deployed site with `?workspace=1`.
- Choose one checkout address for each cashier device. The local and Vercel addresses have independent browser queues. Both post to the same Supabase ledger.
