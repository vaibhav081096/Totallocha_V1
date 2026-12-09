# Totallocha website: high-fidelity prototype

A working, responsive prototype of the Totallocha online store, from the M.Des semester design project (UI/UX internship at Totallocha LLP, Thane).

Everything works with dummy data: browsing, the hero carousel, flip-to-back product cards, the scrolling story section, search, cart, wishlist, checkout with validation, payment success and failure, order tracking, custom orders and the admin order dashboard. Nothing is sent anywhere; reloading the page resets it.

## Run it

It is a static site with no build step. Because the screens are loaded as files, open it through a local web server rather than by double-clicking `index.html`:

```bash
cd totallocha-website
python3 -m http.server 8000
# then open http://localhost:8000
```

Or publish it free with **GitHub Pages**: push this folder to a repository, then go to Settings › Pages › Deploy from a branch › `main` / root.

Open a screen directly with `?start=`: `collection`, `product`, `cart`, `checkout`, `account`, `custom`, `about` or `admin`. For example `http://localhost:8000/?start=admin`.

## What's inside

| Path | What it is |
| --- | --- |
| `index.html` | Entry page |
| `runtime.js` | Small renderer (about 300 lines, no framework) that draws the screens and updates them as you click and type |
| `components/Main.dc.html` | Every screen of the store and its logic (state, cart, checkout, admin) |
| `components/ProductCard.dc.html` | The product tile that flips to the back print |
| `styles/site.css` | Totallocha styles: layout, hero, flip cards, story scroll, admin |
| `styles/shadcn.css` | shadcn/ui design tokens and base components (buttons, inputs, checkbox, switch) |
| `assets/` | Hero photos, product front and back views, logo |

## Design decisions behind it

- **Cofounder feedback:** full-width story hero, crystal-black glass "Shop now" button and glass header, Collections menu on hover, menu order Shop › Collections › New in › About, the story of every print on its product page, an admin dashboard for orders.
- **Backend team:** UPI, card, net banking and cash on delivery; WhatsApp, phone, Instagram and LinkedIn always within reach; loading, payment-failed and sold-out states in the brand style; required policy checkbox at checkout; layouts for phone, tablet and laptop.
- **Accessibility (WCAG 2.2 AA):** visible focus, skip link, pause control on moving content, reduced-motion support, labelled fields with error messages, 24px+ targets.

## Still placeholders

Prices for the DRDO sweatshirt (₹1,499) and Himalaya jacket (₹2,499), shipping and COD fees, return window, fabric and GSM, size chart, contact numbers and grievance officer. Admin orders are sample data.
