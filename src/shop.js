// Rules that do not touch the database: categories, delivery, prices, coupons. All money is whole kobo.
const CATEGORIES = [
  ["phones", "Phones & gadgets", "📱"], ["fashion", "Fashion", "👗"], ["beauty", "Beauty & care", "💄"], ["home", "Home & kitchen", "🏠"],
  ["electronics", "Electronics", "🔌"], ["food", "Food & groceries", "🛒"], ["baby", "Baby & kids", "🧸"], ["sports", "Sports & fitness", "🏋️"],
  ["auto", "Auto & tools", "🔧"], ["books", "Books & school", "📚"], ["art", "Art & crafts", "🎨"], ["other", "Other", "✨"],
];
const CATEGORY_IDS = CATEGORIES.map((c) => c[0]);

const ZONES = {
  "South West": ["Lagos", "Ogun", "Oyo", "Osun", "Ondo", "Ekiti"],
  "South East": ["Abia", "Anambra", "Ebonyi", "Enugu", "Imo"],
  "South South": ["Akwa Ibom", "Bayelsa", "Cross River", "Delta", "Edo", "Rivers"],
  "North Central": ["Benue", "Kogi", "Kwara", "Nasarawa", "Niger", "Plateau", "FCT"],
  "North West": ["Jigawa", "Kaduna", "Kano", "Katsina", "Kebbi", "Sokoto", "Zamfara"],
  "North East": ["Adamawa", "Bauchi", "Borno", "Gombe", "Taraba", "Yobe"],
};
const STATES = Object.values(ZONES).flat().sort();
const zoneOf = (state) => Object.keys(ZONES).find((z) => ZONES[z].includes(state)) || null;

const NAIRA = 100;
const FREE_SHIPPING_OVER = 50000 * NAIRA; // per seller parcel
const COMMISSION = 0.05;

// One parcel per seller. Fee and time depend on how far the seller is from the buyer. These are flat estimates, not a courier quote.
function shipping(shopState, buyerState, shopSubtotal) {
  let tier, fee, min, max;
  if (!buyerState || !zoneOf(buyerState)) { tier = "unknown"; fee = 3500 * NAIRA; min = 3; max = 7; }
  else if (shopState === buyerState) { tier = "same-state"; fee = 1500 * NAIRA; min = 1; max = 2; }
  else if (zoneOf(shopState) === zoneOf(buyerState)) { tier = "same-zone"; fee = 2500 * NAIRA; min = 2; max = 4; }
  else { tier = "far"; fee = 3500 * NAIRA; min = 3; max = 6; }
  const free = shopSubtotal >= FREE_SHIPPING_OVER;
  return { tier, fee: free ? 0 : fee, free, daysMin: min, daysMax: max };
}

// A deal price only counts until the deal ends.
function priceNow(p, now = Date.now()) {
  const onDeal = p.deal_price != null && p.deal_ends && +new Date(p.deal_ends) > now && p.deal_price < p.price;
  return { price: onDeal ? p.deal_price : p.price, was: onDeal ? p.price : (p.was_price && p.was_price > p.price ? p.was_price : null), deal: onDeal, dealEnds: onDeal ? new Date(p.deal_ends).toISOString() : null };
}

// Returns { discount } or { error }.
function couponDiscount(c, subtotal, now = Date.now()) {
  if (!c || !c.active) return { error: "That code is not valid." };
  if (c.expires_at && +new Date(c.expires_at) < now) return { error: "That code has expired." };
  if (c.max_uses != null && c.used >= c.max_uses) return { error: "That code has been used up." };
  if (subtotal < c.min_spend) return { error: `Spend ₦${(c.min_spend / NAIRA).toLocaleString("en-NG")} or more to use this code.` };
  const d = c.percent ? Math.floor((subtotal * c.percent) / 100) : Math.min(c.amount || 0, subtotal);
  return { discount: Math.min(d, subtotal) };
}

function orderStatus(order, items) {
  if (order.status === "cancelled") return "cancelled";
  if (order.status === "pending_payment") return "awaiting payment";
  const f = items.map((i) => i.fulfilment).filter((x) => x !== "cancelled");
  if (f.length && f.every((x) => x === "delivered")) return "delivered";
  if (f.some((x) => x === "shipped" || x === "delivered")) return "on the way";
  return "processing";
}

module.exports = { CATEGORIES, CATEGORY_IDS, STATES, ZONES, zoneOf, shipping, priceNow, couponDiscount, orderStatus, NAIRA, FREE_SHIPPING_OVER, COMMISSION };
