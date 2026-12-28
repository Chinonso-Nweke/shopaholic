(() => {
  const API = window.OJA_API || "";
  const app = document.getElementById("app");
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = (k) => "₦" + (k / 100).toLocaleString("en-NG");
  const ls = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
  const session = { get token() { return ls.get("oja_token", null); }, set(t, u) { ls.set("oja_token", t); ls.set("oja_user", u); }, clear() { ls.set("oja_token", null); ls.set("oja_user", null); }, get user() { return ls.get("oja_user", null); } };
  async function api(path, opts = {}) {
    const headers = { "Content-Type": "application/json" };
    if (session.token) headers.Authorization = "Bearer " + session.token;
    const r = await fetch(API + "/api" + path, { method: opts.method || "GET", headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
    let j = null; try { j = await r.json(); } catch {}
    if (r.status === 401 && session.token && !path.startsWith("/auth/login")) { session.clear(); }
    if (!r.ok) throw Object.assign(new Error((j && j.error) || "Something went wrong. Please try again."), { problems: j && j.problems, status: r.status });
    return j;
  }
  const img = (id) => (id ? `${API}/api/img/${id}` : "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#d6d3d1"/></svg>'));

  // ---- icons, theme ----
  const ICON = { home: '<path d="M3 11l9-8 9 8v10a1 1 0 01-1 1h-5v-7H9v7H4a1 1 0 01-1-1z"/>', deals: '<path d="M20 12l-8 8-9-9V3h8z"/><circle cx="7.5" cy="7.5" r="1.5"/>', cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l3 12h11l2-8H6"/>', bag: '<path d="M5 8h14l-1 12H6zM9 8V6a3 3 0 016 0v2"/>', me: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>', sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>', moon: '<path d="M21 13A9 9 0 1111 3a7 7 0 0010 10z"/>', search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>' };
  const svg = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const themePref = () => ls.get("oja_theme", "auto");
  function applyTheme() { const p = themePref(), dark = p === "dark" || (p === "auto" && mq.matches); document.documentElement.dataset.resolved = dark ? "dark" : "light"; const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = dark ? "#12100e" : "#f97316"; }
  mq.addEventListener && mq.addEventListener("change", applyTheme); applyTheme();
  function toggleTheme() { const dark = document.documentElement.dataset.resolved === "dark"; ls.set("oja_theme", dark ? "light" : "dark"); applyTheme(); const b = $("#themeBtn"); if (b) b.innerHTML = svg(dark ? "moon" : "sun"); }
  function toast(m) { $$(".toast").forEach((x) => x.remove()); const t = document.createElement("div"); t.className = "toast"; t.textContent = m; document.body.appendChild(t); setTimeout(() => t.remove(), 3000); }

  // ---- cart (kept on the phone; the server prices it again at checkout) ----
  const cart = { get: () => ls.get("oja_cart", {}), set: (c) => { ls.set("oja_cart", c); badge(); }, count: () => Object.values(cart.get()).reduce((a, b) => a + b, 0),
    add(id, n = 1) { const c = cart.get(); c[id] = Math.min(20, (c[id] || 0) + n); cart.set(c); }, setQty(id, n) { const c = cart.get(); if (n <= 0) delete c[id]; else c[id] = Math.min(20, n); cart.set(c); }, clear() { cart.set({}); },
    items: () => Object.entries(cart.get()).map(([id, qty]) => ({ id: Number(id), qty })) };
  const badge = () => { const b = $("#cartBadge"); if (!b) return; const n = cart.count(); b.textContent = n; b.hidden = !n; };
  const myState = () => ls.get("oja_state", "");

  let meta = ls.get("oja_meta", null);
  const loadMeta = async () => { try { meta = await api("/meta"); ls.set("oja_meta", meta); } catch {} return meta; };
  function shell(view, body, { q = "", wide = false, cat = "" } = {}) {
    const dark = document.documentElement.dataset.resolved === "dark";
    const m = meta || { categories: [], states: [] };
    const u = session.user;
    const links = [["#/", "Home"], ["#/deals", "🔥 Flash deals"], ["#/new", "New arrivals"], ["#/top", "Top picks"], ["#/shops", "Shops"], ["#/orders", "My orders"], ["#/sell", "Sell on Shopaholic"], [u ? "#/me" : "#/login", u ? "My account" : "Log in or sign up"]];
    if (u && u.admin) links.push(["#/admin", "Admin"]);
    app.innerHTML = `<div class="topstrip"><span>📍 Deliver to <select id="mystate" aria-label="Your state"><option value="">choose state</option>${m.states.map((s) => `<option ${s === myState() ? "selected" : ""}>${s}</option>`).join("")}</select></span><span class="ts-links"><a href="#/sell">Sell</a><a href="${u ? "#/me" : "#/login"}">${u ? esc((u.name || "Account").split(" ")[0]) : "Log in"}</a></span></div>
      <header class="top"><a href="#/" class="logo" style="text-decoration:none;color:var(--text)"><img src="/icon.svg" width="30" height="30" alt="">Shopaholic</a>
        <div class="menuwrap" id="mw"><button class="menubtn" id="mbtn" aria-haspopup="true" aria-expanded="false"><svg viewBox="0 0 24 24" width="18" height="18" style="stroke:currentColor;fill:none;stroke-width:2.2;stroke-linecap:round"><path d="M4 6h16M4 12h16M4 18h16"/></svg><span>Menu</span></button>
          <div class="mega" id="mega"><div class="mcol"><b>Go to</b>${links.map(([h, t]) => `<a href="${h}">${t}</a>`).join("")}</div><div class="mcol cats"><b>Shop by category</b>${m.categories.map((c) => `<a href="#/cat/${c.id}">${c.icon} ${esc(c.name)}</a>`).join("")}</div></div></div>
        <div class="searchwrap"><form class="search" id="sf" autocomplete="off"><select id="scat" aria-label="Category"><option value="">All</option>${m.categories.map((c) => `<option value="${c.id}" ${c.id === cat ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select><input id="sq" type="search" placeholder="Search for anything" value="${esc(q)}" autocomplete="off"><button class="btn primary" aria-label="Search">${svg("search").replace("<svg", '<svg width="18" height="18" style="stroke:currentColor;fill:none;stroke-width:2"')}</button></form><div class="sugbox" id="sugbox" hidden></div></div>
        <div class="hd-r"><a class="icon-btn" href="#/cart" aria-label="Cart" style="text-decoration:none">${svg("cart")}<span class="badge-n" id="cartBadge" hidden></span></a><button class="icon-btn" id="themeBtn" aria-label="Switch between light and dark">${svg(dark ? "sun" : "moon")}</button></div></header>
      ${navigator.onLine === false ? `<div class="offline">You are offline. Browsing needs a connection.</div>` : ""}<main class="${wide ? "wide" : "narrow"}">${body}</main>
      <footer class="foot"><div><b>Shopaholic</b><span>Nigeria-first marketplace. Local sellers, honest delivery times.</span></div><div><a href="#/shops">Shops</a><a href="#/deals">Deals</a><a href="#/sell">Sell with us</a></div></footer>`;
    $("#themeBtn").onclick = toggleTheme; badge();
    $("#mystate").onchange = (e) => { ls.set("oja_state", e.target.value); if (!e.target.value) ls.set("oja_local", false); route(); };
    const sf = $("#sf"); sf.onsubmit = (e) => { e.preventDefault(); const v = $("#sq").value.trim(), c = $("#scat").value; if (v) ls.set("oja_recent", [v, ...ls.get("oja_recent", []).filter((x) => x !== v)].slice(0, 5)); $("#sugbox").hidden = true; location.hash = v ? "#/search/" + encodeURIComponent(v) + (c ? "~" + c : "") : c ? "#/cat/" + c : "#/"; };
    // search suggestions: recent searches when empty, matching products, categories and shops as you type
    const sq = $("#sq"), sb = $("#sugbox"); let st2, seq = 0, cur = -1;
    const recent = () => ls.get("oja_recent", []);
    const go = (h) => { sb.hidden = true; location.hash = h; };
    const draw = (groups) => { cur = -1; const html = groups.map((g) => (g.items.length ? `<div class="sg-h">${g.title}</div>` + g.items.map((i) => `<a class="sg" href="${i.href}" data-q="${esc(i.q || "")}">${i.icon || "🔍"} <span>${i.html}</span></a>`).join("") : "")).join(""); sb.innerHTML = html; sb.hidden = !html; };
    const hi = (q, t) => { const i = t.toLowerCase().indexOf(q.toLowerCase()); return i < 0 || !q ? esc(t) : esc(t.slice(0, i)) + "<b>" + esc(t.slice(i, i + q.length)) + "</b>" + esc(t.slice(i + q.length)); };
    const show = async () => {
      const v = sq.value.trim(), my = ++seq;
      if (!v) return draw([{ title: "Recent searches", items: recent().map((r) => ({ href: "#/search/" + encodeURIComponent(r), q: r, icon: "🕘", html: esc(r) })) }, { title: "Popular categories", items: (meta ? meta.categories : []).slice(0, 5).map((c) => ({ href: "#/cat/" + c.id, icon: c.icon, html: esc(c.name) })) }]);
      try { const r = await api("/suggest?q=" + encodeURIComponent(v)); if (my !== seq) return;
        draw([{ title: "Products", items: r.products.map((p) => ({ href: "#/search/" + encodeURIComponent(p.title), q: p.title, html: hi(v, p.title) })) }, { title: "Categories", items: r.categories.map((c) => ({ href: "#/cat/" + c.id, icon: c.icon, html: "in " + esc(c.name) })) }, { title: "Shops", items: r.shops.map((s) => ({ href: "#/shop/" + s.slug, icon: "🏪", html: esc(s.name) })) }]);
        if (sb.hidden) draw([{ title: "", items: [{ href: "#/search/" + encodeURIComponent(v), html: "Search for “" + esc(v) + "”" }] }]);
      } catch {}
    };
    sq.addEventListener("input", () => { clearTimeout(st2); st2 = setTimeout(show, 140); }); sq.addEventListener("focus", show);
    sq.addEventListener("keydown", (e) => { const its = $$(".sg", sb); if (sb.hidden || !its.length) return; if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); cur = (cur + (e.key === "ArrowDown" ? 1 : -1) + its.length) % its.length; its.forEach((x, n) => x.classList.toggle("on", n === cur)); } else if (e.key === "Enter" && cur >= 0) { e.preventDefault(); its[cur].click(); } else if (e.key === "Escape") sb.hidden = true; });
    sb.addEventListener("mousedown", (e) => e.preventDefault());
    sb.addEventListener("click", (e) => { const a = e.target.closest(".sg"); if (a) { if (a.dataset.q) ls.set("oja_recent", [a.dataset.q, ...recent().filter((x) => x !== a.dataset.q)].slice(0, 5)); sb.hidden = true; } });
    sq.addEventListener("blur", () => setTimeout(() => (sb.hidden = true), 120));
    // menu box: opens on hover (or tap on touch screens) and folds back when the pointer leaves
    const mw = $("#mw"), mb = $("#mbtn"); let ct;
    const open = (o) => { clearTimeout(ct); mw.classList.toggle("open", o); mb.setAttribute("aria-expanded", o); };
    mw.addEventListener("mouseenter", () => open(true)); mw.addEventListener("mouseleave", () => { clearTimeout(ct); ct = setTimeout(() => open(false), 160); });
    mb.addEventListener("click", () => open(!mw.classList.contains("open")));
    mw.addEventListener("focusin", () => open(true)); mw.addEventListener("focusout", (e) => { if (!mw.contains(e.relatedTarget)) open(false); });
    $("#mega").addEventListener("click", (e) => { if (e.target.closest("a")) open(false); });
    document.addEventListener("click", (e) => { if (!e.target.closest("#mw")) mw.classList.remove("open"); }, { once: true });
  }
  const stars = (r) => (r ? `<span class="stars">★</span> ${r}` : "");
  const pct = (p) => (p.was ? Math.round((1 - p.price / p.was) * 100) : 0);
  const eta = (p) => (p.eta ? `<div class="eta">Delivery in ${p.eta.min === p.eta.max ? p.eta.min : p.eta.min + "-" + p.eta.max} days</div>` : `<div class="meta">Ships from ${esc(p.shop.state)}</div>`);
  const pcard = (p) => `<a class="pc" href="#/p/${p.id}"><div class="im"><img loading="lazy" src="${img(p.image)}" alt="${esc(p.title)}">${pct(p) ? `<span class="tag">-${pct(p)}%</span>` : ""}</div><div class="bd"><div class="t">${esc(p.title)}</div><div><span class="price ${p.deal ? "deal" : ""}">${money(p.price)}</span>${p.was ? `<span class="was">${money(p.was)}</span>` : ""}</div><div class="meta">${stars(p.rating)}${p.rating ? " · " : ""}${p.sold ? p.sold + " sold" : "New"}${p.shop.verified ? " · ✓ Verified" : ""}</div>${eta(p)}</div></a>`;
  const skeletons = (n = 6) => `<div class="grid">${Array.from({ length: n }, () => `<div class="sk" style="height:230px;margin:0"></div>`).join("")}</div>`;
  const fmtCd = (ms) => { if (ms <= 0) return "Ended"; const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };
  setInterval(() => $$("[data-ends]").forEach((el) => (el.textContent = fmtCd(new Date(el.dataset.ends) - Date.now()))), 1000);
  const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { const b = $("#app"); if (e.status === 401) { sessionStorage.setItem("oja_next", location.hash); location.hash = "#/login"; return; } b.insertAdjacentHTML("beforeend", `<div class="card warn" style="margin-top:12px">${esc(e.message)}</div>`); } };
  const needLogin = () => { if (session.token) return false; sessionStorage.setItem("oja_next", location.hash); location.hash = "#/login"; return true; };

  // ---- HOME (curated sections, each linking to its own page) ----
  const row = (title, href, items, extra = "") => (items.length ? `<section class="sec"><div class="sec-h"><h2>${title}</h2><a href="${href}">See all →</a></div>${extra}<div class="prow">${items.map(pcard).join("")}</div></section>` : "");
  async function viewHome() {
    const m = meta || (await loadMeta()) || { categories: [], states: [] };
    const st = myState();
    shell("home", `<section class="hero2"><div class="hbig"><span class="kick">Made for Nigeria</span><h1>Shop from sellers near you</h1><p>Real delivery times by state, pay on delivery, and new deals every day.</p><div class="hbtn"><a class="btn primary" href="#/deals">Shop deals</a><a class="btn ghost" href="#/sell">Start selling</a></div></div>
        <a class="hside s1" href="#/deals"><b>🔥 Flash deals</b><span>Prices that end soon</span></a><a class="hside s2" href="#/new"><b>✨ New arrivals</b><span>Just listed by sellers</span></a></section>
      <div class="trust"><div><b>🚚 Honest delivery</b><span>Estimate for your state on every item</span></div><div><b>💵 Pay on delivery</b><span>Or pay by card with Paystack</span></div><div><b>✓ Verified sellers</b><span>Reported listings get hidden</span></div><div><b>⭐ Real reviews</b><span>Only from people who bought</span></div></div>
      <section class="sec"><div class="sec-h"><h2>Shop by category</h2></div><div class="tiles">${m.categories.map((c) => `<a class="tile" href="#/cat/${c.id}"><span class="ti">${c.icon}</span>${esc(c.name)}</a>`).join("")}</div></section>
      <div id="hrows"><div class="prow">${Array.from({ length: 5 }, () => `<div class="sk" style="height:230px;width:170px;flex:none;margin:0"></div>`).join("")}</div></div>`, { wide: true });
    const ship = st ? "&ship=" + encodeURIComponent(st) : "";
    const [d, t, n, sh, near] = await Promise.all([api("/products?deal=1" + ship), api("/products?sort=popular" + ship), api("/products?sort=new" + ship), api("/shops"), st ? api("/products?sort=popular&state=" + encodeURIComponent(st) + ship) : Promise.resolve({ products: [] })]);
    const box = $("#hrows"); if (!box) return;
    const soon = d.products.map((p) => p.dealEnds).sort()[0];
    const html = (d.products.length ? `<section class="deals"><div class="sec-h"><h2>🔥 Flash deals <span class="cd" data-ends="${soon}">${fmtCd(new Date(soon) - Date.now())}</span></h2><a href="#/deals">See all →</a></div><div class="prow">${d.products.slice(0, 10).map(pcard).join("")}</div></section>` : "")
      + (near.products.length ? row(`Near you in ${esc(st)}`, "#/top", near.products.slice(0, 10)) : "")
      + row("Trending now", "#/top", t.products.slice(0, 10)) + row("Just listed", "#/new", n.products.slice(0, 10))
      + (sh.shops.length ? `<section class="sec"><div class="sec-h"><h2>Shops to explore</h2><a href="#/shops">All shops →</a></div><div class="prow shops">${sh.shops.slice(0, 8).map(shopCard).join("")}</div></section>` : "");
    box.innerHTML = html || `<div class="empty">No products yet. Sellers are joining. Want to be the first? <a href="#/sell">Open your shop</a>.</div>`;
  }
  const shopCard = (s) => `<a class="shopc" href="#/shop/${esc(s.slug)}"><span class="av">${esc(s.name[0].toUpperCase())}</span><b>${esc(s.name)}</b>${s.verified ? `<span class="badge verified">✓ Verified</span>` : ""}<span class="meta">${esc(s.city)}, ${esc(s.state)} · ${s.products} items</span></a>`;
  async function viewShops() {
    shell("home", `<h1 class="pt">Shops</h1><div id="sl"><div class="sk"></div></div>`, { wide: true });
    const r = await api("/shops"); $("#sl").innerHTML = r.shops.length ? `<div class="shopgrid">${r.shops.map(shopCard).join("")}</div>` : `<div class="empty">No shops with products yet.</div>`;
  }

  // ---- LISTING PAGES: search, category, deals, new, top ----
  async function viewBrowse({ q = "", deal = false, cat = "", sort: forced = "", title = "" } = {}) {
    const sort = forced || ls.get("oja_sort", "popular"), local = ls.get("oja_local", false);
    const m = meta || (await loadMeta()) || { categories: [], states: [] };
    const cn = (m.categories.find((c) => c.id === cat) || {}).name;
    const f = ls.get("oja_price", { min: "", max: "" });
    shell(deal ? "deals" : "home", `<nav class="crumbs"><a href="#/">Home</a> › <span>${esc(title || (deal ? "Flash deals" : q ? "Search" : cn || "All products"))}</span></nav>
      <h1 class="pt">${esc(title || (deal ? "🔥 Flash deals" : q ? "Results for “" + q + "”" : cn || "All products"))}</h1>
      <div class="hscroll" id="cats">${m.categories.map((c) => `<button class="chip ${cat === c.id ? "on" : ""}" data-c="${c.id}">${c.icon} ${esc(c.name)}</button>`).join("")}</div>
      <div class="filters">${forced ? "" : `<select id="sort" aria-label="Sort"><option value="popular">Popular</option><option value="new">Newest</option><option value="price_asc">Price: low to high</option><option value="price_desc">Price: high to low</option><option value="rating">Best rated</option></select>`}
        <span class="pr"><input id="pmin" inputmode="numeric" placeholder="Min ₦" value="${esc(f.min)}"><input id="pmax" inputmode="numeric" placeholder="Max ₦" value="${esc(f.max)}"><button class="btn" id="papply">Apply</button></span>
        ${myState() ? `<button class="chip ${local ? "on" : ""}" id="localchip">📍 Sellers in ${esc(myState())}</button>` : ""}</div>
      <div id="list">${skeletons()}</div><div id="more" style="text-align:center;margin:14px 0"></div>`, { q, wide: true, cat });
    const so = $("#sort"); if (so) { so.value = sort; so.onchange = (e) => { ls.set("oja_sort", e.target.value); viewBrowse({ q, deal, cat, sort: forced, title }); }; }
    $("#cats").onclick = (e) => { const b = e.target.closest("[data-c]"); if (!b) return; location.hash = cat === b.dataset.c ? "#/" : "#/cat/" + b.dataset.c; };
    $("#papply").onclick = () => { ls.set("oja_price", { min: $("#pmin").value.replace(/\D/g, ""), max: $("#pmax").value.replace(/\D/g, "") }); viewBrowse({ q, deal, cat, sort: forced, title }); };
    const lc = $("#localchip"); if (lc) lc.onclick = () => { ls.set("oja_local", !local); viewBrowse({ q, deal, cat, sort: forced, title }); };
    let page = 0;
    const load = guard(async () => {
      const qs = new URLSearchParams({ sort, page }); if (q) qs.set("q", q); if (deal) qs.set("deal", 1); if (cat) qs.set("cat", cat); if (f.min) qs.set("min", f.min); if (f.max) qs.set("max", f.max); if (myState()) { qs.set("ship", myState()); if (local) qs.set("state", myState()); }
      const r = await api("/products?" + qs); const list = $("#list"); if (!list) return;
      if (page === 0) list.innerHTML = r.products.length ? `<div class="grid" id="g"></div>` : `<div class="empty">Nothing here yet.<br><br><a class="btn" href="#/">Back to home</a></div>`;
      const g = $("#g"); if (g) g.insertAdjacentHTML("beforeend", r.products.map(pcard).join(""));
      $("#more").innerHTML = r.more ? `<button class="btn" id="morebtn">Show more</button>` : ""; const mb = $("#morebtn"); if (mb) mb.onclick = () => { page++; mb.disabled = true; load(); };
    });
    load();
  }

  // ---- PRODUCT ----
  async function viewProduct(id) {
    shell("home", `<div class="sk" style="height:320px"></div>`);
    const r = await api(`/products/${id}` + (myState() ? "?state=" + encodeURIComponent(myState()) : ""));
    const p = r.product, sh = r.shop, imgs = p.images && p.images.length ? p.images : [null];
    shell("home", `<p style="margin:0 0 6px"><a href="javascript:history.back()">← Back</a></p>
      <div class="gallery" id="gal">${imgs.map((i) => `<img src="${img(i)}" alt="${esc(p.title)}">`).join("")}</div>
      ${imgs.length > 1 ? `<div class="thumbs" id="thumbs">${imgs.map((i, k) => `<img src="${img(i)}" data-k="${k}" class="${k ? "" : "on"}" alt="">`).join("")}</div>` : ""}
      <h1 style="font-size:22px">${esc(p.title)}</h1>
      <div><span class="price ${p.deal ? "deal" : ""}" style="font-size:26px">${money(p.price)}</span>${p.was ? `<span class="was" style="font-size:15px">${money(p.was)}</span> <span class="tag" style="position:static;background:var(--bad);color:#fff;border-radius:999px;padding:2px 8px;font-size:12px;font-weight:800">-${pct(p)}%</span>` : ""}</div>
      ${p.deal ? `<p style="margin:6px 0"><span class="cd" data-ends="${p.dealEnds}">${fmtCd(new Date(p.dealEnds) - Date.now())}</span> <span class="small muted">left on this deal price</span></p>` : ""}
      <div class="meta" style="margin:6px 0">${stars(p.rating)}${p.rating ? ` (${p.ratings}) · ` : ""}${p.sold} sold · ${p.stock <= 5 ? `<b style="color:var(--bad)">Only ${p.stock} left</b>` : p.stock + " in stock"}</div>
      <div class="card"><b>Delivery</b>
        <div class="row" style="margin:6px 0 0;align-items:center"><select id="dstate" style="margin:0"><option value="">Choose your state</option>${(meta ? meta.states : []).map((s) => `<option ${s === myState() ? "selected" : ""}>${s}</option>`).join("")}</select></div>
        <div id="dinfo" class="small" style="margin-top:6px">${r.delivery ? deliveryText(r.delivery) : "Choose your state to see the delivery time and fee."}</div>
        <div class="small muted" style="margin-top:4px">Ships from ${esc(sh.state)}. Times are estimates.</div></div>
      <div class="card"><a href="#/shop/${esc(sh.slug)}" style="text-decoration:none"><b>${esc(sh.name)}</b></a> ${sh.verified ? `<span class="badge verified">✓ Verified seller</span>` : `<span class="badge">New seller</span>`}<div class="small muted">${sh.products} products · ${esc(sh.state)}</div></div>
      ${p.description ? `<div class="card"><b>About this item</b><p style="white-space:pre-wrap;margin:6px 0 0">${esc(p.description)}</p></div>` : ""}
      <h2>Reviews (${p.ratings})</h2>${r.reviews.length ? r.reviews.map((v) => `<div class="card"><span class="stars">${"★".repeat(v.rating)}${"☆".repeat(5 - v.rating)}</span> <b>${esc(v.name)}</b><p style="margin:4px 0 0">${esc(v.text)}</p></div>`).join("") : `<p class="muted">No reviews yet.</p>`}
      <p class="small"><a href="#" id="rep">🚩 Report this listing</a></p>
      <div class="bar"><div class="qty"><button id="qm">−</button><span id="qv">1</span><button id="qp">+</button></div><button class="btn primary" id="add" style="flex:1" ${p.stock ? "" : "disabled"}>${p.stock ? "Add to cart" : "Sold out"}</button><button class="btn" id="buy" ${p.stock ? "" : "disabled"}>Buy now</button></div>`);
    let q = 1; const setQ = (n) => { q = Math.max(1, Math.min(Math.min(20, p.stock), n)); $("#qv").textContent = q; };
    $("#qm").onclick = () => setQ(q - 1); $("#qp").onclick = () => setQ(q + 1);
    $("#add").onclick = () => { cart.add(p.id, q); toast("Added to cart"); };
    $("#buy").onclick = () => { cart.add(p.id, q); location.hash = "#/checkout"; };
    $("#dstate").onchange = async (e) => { ls.set("oja_state", e.target.value); if (!e.target.value) return; const x = await api(`/products/${id}?state=${encodeURIComponent(e.target.value)}`); $("#dinfo").innerHTML = deliveryText(x.delivery); };
    const th = $("#thumbs"); if (th) th.onclick = (e) => { const t = e.target.closest("[data-k]"); if (!t) return; $("#gal").scrollTo({ left: $("#gal").clientWidth * Number(t.dataset.k), behavior: "smooth" }); $$("#thumbs img").forEach((x) => x.classList.toggle("on", x === t)); };
    $("#rep").onclick = async (e) => { e.preventDefault(); if (needLogin()) return; try { await api(`/products/${id}/report`, { method: "POST", body: {} }); toast("Reported. Thank you."); } catch (er) { toast(er.message); } };
    if (r.canReview) $("#rep").parentElement.insertAdjacentHTML("beforebegin", `<div class="card"><b>You bought this. How was it?</b><div class="rate" id="rate">${[1, 2, 3, 4, 5].map((n) => `<button data-n="${n}">★</button>`).join("")}</div><textarea id="rtext" maxlength="600" placeholder="Tell others about it (optional)"></textarea><button class="btn primary" id="rsend">Post review</button></div>`), (() => { let n = 0; $("#rate").onclick = (e) => { const b = e.target.closest("[data-n]"); if (!b) return; n = Number(b.dataset.n); $$("#rate button").forEach((x) => x.classList.toggle("on", Number(x.dataset.n) <= n)); }; $("#rsend").onclick = async () => { if (!n) return toast("Choose a star rating."); try { await api(`/products/${id}/reviews`, { method: "POST", body: { rating: n, text: $("#rtext").value } }); toast("Thanks for your review"); viewProduct(id); } catch (er) { toast(er.message); } }; })();
  }
  const deliveryText = (d) => `<b>${d.daysMin === d.daysMax ? d.daysMin : d.daysMin + "-" + d.daysMax} days</b> · ${d.free ? "<b style='color:var(--ok)'>Free delivery</b>" : "delivery " + money(d.fee)}`;

  // ---- CART ----
  async function viewCart() {
    const items = cart.items();
    if (!items.length) return shell("cart", `<h1>Your cart</h1><div class="empty">Your cart is empty.<br><br><a class="btn primary" href="#/">Start shopping</a></div>`);
    shell("cart", `<h1>Your cart</h1><div id="cb"><div class="sk"></div></div>`);
    const state = myState(); let coupon = ls.get("oja_coupon", "");
    const draw = guard(async () => {
      const q = await api("/checkout/quote", { method: "POST", body: { items: cart.items(), state, coupon } });
      const cur = cart.get(); for (const pr of q.problems) if (pr.error.startsWith("This item")) { delete cur[pr.id]; } cart.set(cur);
      if (!cart.items().length) return viewCart();
      const probs = Object.fromEntries(q.problems.map((p) => [p.id, p.error]));
      $("#cb").innerHTML = `<div class="card">${q.lines.map((l) => `<div class="line"><a href="#/p/${l.id}"><img src="${img(l.image)}" alt=""></a><div class="x"><div style="font-size:14px">${esc(l.title)}</div><div class="meta">${esc(l.shopName)} · ${esc(l.shopState)}</div><div><b class="${l.deal ? "price deal" : ""}">${money(l.price)}</b></div>${probs[l.id] ? `<div class="small" style="color:var(--bad)">${esc(probs[l.id])}</div>` : ""}<div style="display:flex;gap:10px;align-items:center;margin-top:4px"><div class="qty"><button data-d="-1" data-i="${l.id}">−</button><span>${l.qty}</span><button data-d="1" data-i="${l.id}">+</button></div><a href="#" data-rm="${l.id}" class="small">Remove</a></div></div></div>`).join("")}</div>
        <div class="card"><b>Discount code</b><div class="row" style="margin-top:6px"><input id="cc" placeholder="Enter code" value="${esc(coupon)}" style="flex:1;margin:0;text-transform:uppercase"><button class="btn" id="capply">Apply</button></div>${q.coupon ? `<div class="small" style="margin-top:6px;color:var(${q.coupon.ok ? "--ok" : "--bad"})">${q.coupon.ok ? "Code applied: -" + money(q.coupon.discount) : esc(q.coupon.error)}</div>` : ""}</div>
        <div class="card"><div class="sum"><span>Items</span><span>${money(q.subtotal)}</span></div>${q.shops.map((s) => `<div class="sum small muted"><span>Delivery from ${esc(s.name)} (${s.daysMin === s.daysMax ? s.daysMin : s.daysMin + "-" + s.daysMax} days)</span><span>${s.free ? "Free" : state ? money(s.fee) : "pick state"}</span></div>`).join("")}${q.discount ? `<div class="sum" style="color:var(--ok)"><span>Discount</span><span>-${money(q.discount)}</span></div>` : ""}<div class="sum big"><span>Total</span><span>${money(q.total)}</span></div>
        ${state ? "" : `<div class="small muted">Delivery fees are shown once you choose your state at checkout.</div>`}</div>
        <button class="btn primary big" id="checkout" ${q.problems.length ? "disabled" : ""}>Checkout</button>`;
      $("#cb").onclick = (e) => { const b = e.target.closest("[data-d]"), rm = e.target.closest("[data-rm]"); if (b) { cart.setQty(Number(b.dataset.i), (cart.get()[b.dataset.i] || 0) + Number(b.dataset.d)); draw(); } if (rm) { e.preventDefault(); cart.setQty(Number(rm.dataset.rm), 0); draw(); } };
      $("#capply").onclick = () => { coupon = $("#cc").value.trim().toUpperCase(); ls.set("oja_coupon", coupon); draw(); };
      $("#checkout").onclick = () => (location.hash = "#/checkout");
    });
    draw();
  }

  // ---- CHECKOUT ----
  async function viewCheckout() {
    if (!cart.items().length) { location.hash = "#/cart"; return; }
    if (needLogin()) return;
    const m = meta || (await loadMeta()) || { states: [], card: false };
    const a = ls.get("oja_addr", { name: (session.user || {}).name || "", phone: "", street: "", city: "", state: myState() });
    shell("cart", `<h1>Checkout</h1>
      ${session.user && !session.user.verified ? `<div class="card warn">Confirm your email on the <a href="#/me">Me tab</a> before ordering. It takes a minute.</div>` : ""}
      <form class="card" id="cf" novalidate><b>Delivery address</b>
        <label class="f" for="an">Full name</label><input id="an" autocomplete="name" value="${esc(a.name)}"><label class="f" for="ap">Phone number</label><input id="ap" inputmode="tel" autocomplete="tel" value="${esc(a.phone)}" placeholder="08012345678">
        <label class="f" for="as">Street address</label><input id="as" autocomplete="street-address" value="${esc(a.street)}"><div class="row" style="margin:0"><div style="flex:1"><label class="f" for="ac">Town / city</label><input id="ac" value="${esc(a.city)}"></div><div style="flex:1"><label class="f" for="ast">State</label><select id="ast"><option value="">Choose</option>${m.states.map((s) => `<option ${s === a.state ? "selected" : ""}>${s}</option>`).join("")}</select></div></div>
        <b style="display:block;margin-top:14px">Payment</b>
        <label class="pay on" id="pcod"><input type="radio" name="pm" value="cod" checked><div><b>Pay on delivery</b><div class="small muted">Pay the rider when it arrives.</div></div></label>
        ${m.providers && m.providers.paystack ? `<label class="pay"><input type="radio" name="pm" value="paystack"><div><b>Card, bank transfer or USSD (Paystack)</b><div class="small muted">Pay securely online with Paystack.</div></div></label>` : ""}
        ${m.providers && m.providers.flutterwave ? `<label class="pay"><input type="radio" name="pm" value="flutterwave"><div><b>Card, bank transfer or mobile money (Flutterwave)</b><div class="small muted">Pay securely online with Flutterwave.</div></div></label>` : ""} : ""}
        <div id="qsum" class="card" style="margin:12px 0 0"><div class="sk" style="height:80px;margin:0"></div></div>
        <div class="err small" id="cerr" role="alert" style="color:var(--bad);min-height:20px;margin-top:6px"></div>
        <button class="btn primary big" id="place">Place order</button></form>`);
    let coupon = ls.get("oja_coupon", "");
    const quote = async () => { const st = $("#ast").value; try { const q = await api("/checkout/quote", { method: "POST", body: { items: cart.items(), state: st, coupon } }); $("#qsum").innerHTML = `<div class="sum"><span>Items</span><span>${money(q.subtotal)}</span></div><div class="sum"><span>Delivery</span><span>${st ? (q.shipping ? money(q.shipping) : "Free") : "choose state"}</span></div>${q.discount ? `<div class="sum" style="color:var(--ok)"><span>Discount (${esc(q.coupon.code)})</span><span>-${money(q.discount)}</span></div>` : ""}<div class="sum big"><span>Total</span><span>${money(q.total)}</span></div>${st ? `<div class="small muted">${q.shops.map((s) => esc(s.name) + ": " + (s.daysMin === s.daysMax ? s.daysMin : s.daysMin + "-" + s.daysMax) + " days").join(" · ")}</div>` : ""}`; } catch (e) { $("#qsum").textContent = e.message; } };
    quote(); $("#ast").onchange = () => { ls.set("oja_state", $("#ast").value); quote(); };
    $$(".pay").forEach((l) => (l.onclick = () => $$(".pay").forEach((x) => x.classList.toggle("on", x === l))));
    $("#cf").onsubmit = async (e) => {
      e.preventDefault(); const err = $("#cerr"), btn = $("#place"); err.textContent = ""; btn.disabled = true; btn.textContent = "Placing order…";
      const address = { name: $("#an").value, phone: $("#ap").value, street: $("#as").value, city: $("#ac").value, state: $("#ast").value }; ls.set("oja_addr", address);
      try {
        const r = await api("/orders", { method: "POST", body: { items: cart.items(), address, coupon, method: $("input[name=pm]:checked").value } });
        cart.clear(); ls.set("oja_coupon", "");
        if (r.pay) { location.href = r.pay; return; }
        toast("Order placed. Thank you!"); location.hash = "#/order/" + r.id;
      } catch (x) { err.textContent = x.message; btn.disabled = false; btn.textContent = "Place order"; if (x.problems) { setTimeout(() => (location.hash = "#/cart"), 1200); } }
    };
  }

  // ---- ORDERS ----
  const statusChip = (s) => `<span class="status ${s === "delivered" ? "delivered" : s === "cancelled" ? "cancelled" : s === "on the way" ? "way" : ""}">${esc(s)}</span>`;
  async function viewOrders() {
    if (needLogin()) return;
    shell("orders", `<h1>My orders</h1><div id="ol"><div class="sk"></div></div>`);
    const { orders } = await api("/orders");
    $("#ol").innerHTML = orders.length ? orders.map((o) => `<a class="card" href="#/order/${o.id}" style="display:block;text-decoration:none;color:inherit;font-weight:400"><div style="display:flex;justify-content:space-between"><b>Order #${o.id}</b>${statusChip(o.status)}</div><div class="small muted">${new Date(o.createdAt).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" })} · ${o.items.reduce((a, i) => a + i.qty, 0)} items · ${money(o.total)}</div><div class="row" style="margin-top:8px">${o.items.slice(0, 4).map((i) => `<img src="${img(i.image)}" width="48" height="48" style="border-radius:10px;object-fit:cover" alt="">`).join("")}</div></a>`).join("") : `<div class="empty">No orders yet.<br><br><a class="btn primary" href="#/">Start shopping</a></div>`;
  }
  async function viewOrder(id) {
    if (needLogin()) return;
    shell("orders", `<div class="sk"></div>`);
    const { order: o } = await api("/orders/" + id);
    const fl = { placed: "Packing", shipped: "On the way", delivered: "Delivered", cancelled: "Cancelled" };
    shell("orders", `<p style="margin:0"><a href="#/orders">← My orders</a></p><h1>Order #${o.id} ${statusChip(o.status)}</h1>
      <div class="card">${o.items.map((i) => `<div class="line"><a href="#/p/${i.productId || ""}"><img src="${img(i.image)}" alt=""></a><div class="x"><div style="font-size:14px">${esc(i.title)}</div><div class="meta">${i.qty} × ${money(i.price)}</div><span class="status ${i.fulfilment === "delivered" ? "delivered" : i.fulfilment === "cancelled" ? "cancelled" : i.fulfilment === "shipped" ? "way" : ""}">${fl[i.fulfilment]}</span>${i.fulfilment === "delivered" && i.productId ? ` <a class="small" href="#/p/${i.productId}">Rate this item</a>` : ""}</div></div>`).join("")}</div>
      <div class="card"><div class="sum"><span>Items</span><span>${money(o.subtotal)}</span></div><div class="sum"><span>Delivery</span><span>${o.shipping ? money(o.shipping) : "Free"}</span></div>${o.discount ? `<div class="sum"><span>Discount</span><span>-${money(o.discount)}</span></div>` : ""}<div class="sum big"><span>Total</span><span>${money(o.total)}</span></div><div class="small muted">${o.method === "cod" ? (o.paid ? "Paid" : "Pay on delivery") : o.paid ? "Paid by card" : "Not paid yet"}</div></div>
      <div class="card"><b>Delivering to</b><div>${esc(o.address.name)} · ${esc(o.address.phone)}</div><div class="muted">${esc(o.address.street)}, ${esc(o.address.city)}, ${esc(o.address.state)}</div></div>
      ${o.rawStatus === "pending_payment" ? `<button class="btn primary big" id="chk">I have paid. Check payment</button>` : ""}
      ${["placed"].includes(o.rawStatus) && !o.paid && o.items.every((i) => i.fulfilment === "placed") ? `<button class="btn big" id="cancel" style="margin-top:8px">Cancel this order</button>` : ""}`);
    const c = $("#cancel"); if (c) c.onclick = async () => { if (!confirm("Cancel this order?")) return; try { await api(`/orders/${id}/cancel`, { method: "POST", body: {} }); toast("Order cancelled"); viewOrder(id); } catch (e) { toast(e.message); } };
    const k = $("#chk"); if (k) k.onclick = async () => { try { const r = await api(`/orders/${id}/verify`, { method: "POST", body: {} }); toast(r.paid ? "Payment received. Thank you!" : "We have not received the payment yet."); viewOrder(id); } catch (e) { toast(e.message); } };
  }
  async function viewPay(id) {
    if (needLogin()) return;
    shell("orders", `<h1>Checking your payment…</h1><div class="sk"></div>`);
    for (let i = 0; i < 5; i++) { const r = await api(`/orders/${id}/verify`, { method: "POST", body: {} }); if (r.paid) { toast("Payment received. Thank you!"); location.hash = "#/order/" + id; return; } await new Promise((x) => setTimeout(x, 2500)); }
    toast("We have not seen the payment yet. It can take a minute."); location.hash = "#/order/" + id;
  }

  // ---- SHOP PAGE ----
  async function viewShop(slug) {
    shell("home", `<div class="sk"></div>`);
    const { shop: s } = await api("/shops/" + encodeURIComponent(slug));
    shell("home", `<p style="margin:0"><a href="javascript:history.back()">← Back</a></p><h1>${esc(s.name)} ${s.verified ? `<span class="badge verified">✓ Verified</span>` : ""}</h1><p class="muted" style="margin:0">${esc(s.city)}, ${esc(s.state)}</p>${s.about ? `<p>${esc(s.about)}</p>` : ""}<div id="list">${skeletons(4)}</div>`, { wide: true });
    const r = await api("/products?shop=" + s.id + (myState() ? "&ship=" + encodeURIComponent(myState()) : "")); $("#list").innerHTML = r.products.length ? `<div class="grid">${r.products.map(pcard).join("")}</div>` : `<div class="empty">No products right now.</div>`;
  }

  // ---- ACCOUNT: sign up, log in, forgot password ----
  const authForm = (title, sub, fields, button, extra = "") => `<h1>${title}</h1><p class="muted" style="margin:0 0 6px">${sub}</p><form class="card" id="af" novalidate>${fields}<div class="err small" id="aerr" role="alert" style="color:var(--bad);min-height:20px;margin-top:8px"></div><button class="btn primary big" id="asubmit">${button}</button>${extra}</form>`;
  const field = (id, label, type = "text", attrs = "") => `<label class="f" for="${id}">${label}</label><input id="${id}" type="${type}" ${attrs}>`;
  const pwField = (id, label, auto) => `<label class="f" for="${id}">${label}</label><div style="position:relative"><input id="${id}" type="password" autocomplete="${auto}" minlength="8" style="padding-right:64px"><button type="button" class="btn small" data-eye="${id}" style="position:absolute;right:6px;top:8px;padding:6px 10px">Show</button></div>`;
  function wireAuth(handler) {
    document.querySelectorAll("[data-eye]").forEach((b) => (b.onclick = () => { const i = $("#" + b.dataset.eye); const show = i.type === "password"; i.type = show ? "text" : "password"; b.textContent = show ? "Hide" : "Show"; }));
    $("#af").onsubmit = async (e) => {
      e.preventDefault(); const btn = $("#asubmit"), err = $("#aerr"); err.textContent = ""; btn.disabled = true; const label = btn.textContent; btn.textContent = "Please wait…";
      try { await handler(); } catch (x) { err.textContent = x.message; } finally { btn.disabled = false; btn.textContent = label; }
    };
  }
  const afterLogin = (r, msg) => { session.set(r.token, r.user); toast(msg); const next = sessionStorage.getItem("oja_next"); sessionStorage.removeItem("oja_next"); location.hash = next || "#/me"; };
  const need = (v, msg) => { if (!v) throw new Error(msg); };
  const emailRx = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function viewLogin() {
    shell("me", authForm("Welcome back", "Log in to see your orders and sell on Shopaholic.", field("em", "Email", "email", 'autocomplete="email" inputmode="email" autocapitalize="off"') + pwField("pw", "Password", "current-password"), "Log in", `<p style="text-align:center;margin:14px 0 0"><a href="#/forgot">Forgot password?</a></p><p style="text-align:center;margin:8px 0 0" class="muted">New here? <a href="#/signup">Create an account</a></p>`));
    wireAuth(async () => {
      const email = $("#em").value.trim(); need(emailRx.test(email), "Enter a valid email address."); need($("#pw").value, "Enter your password.");
      afterLogin(await api("/auth/login", { method: "POST", body: { email, password: $("#pw").value } }), "Logged in");
    });
  }
  function viewSignup() {
    shell("me", authForm("Create your account", "It is free. Your orders stay with you on any phone.", field("nm", "Your name (optional)", "text", 'autocomplete="name" maxlength="40"') + field("em", "Email", "email", 'autocomplete="email" inputmode="email" autocapitalize="off"') + pwField("pw", "Password (8 or more characters)", "new-password"), "Create account", `<p style="text-align:center;margin:14px 0 0" class="muted">Already have one? <a href="#/login">Log in</a></p>`));
    wireAuth(async () => {
      const email = $("#em").value.trim(); need(emailRx.test(email), "Enter a valid email address."); need($("#pw").value.length >= 8, "Use at least 8 characters for your password.");
      afterLogin(await api("/auth/signup", { method: "POST", body: { name: $("#nm").value, email, password: $("#pw").value } }), "Account created");
    });
  }
  function viewForgot() {
    let stage = 1, email = "";
    const draw = () => {
      shell("me", stage === 1
        ? authForm("Forgot your password?", "Enter your email and we will send you a 6-digit code.", field("em", "Email", "email", 'autocomplete="email" inputmode="email" autocapitalize="off"'), "Send me a code", `<p style="text-align:center;margin:14px 0 0"><a href="#/login">Back to log in</a></p>`)
        : authForm("Check your email", `We sent a 6-digit code to <b>${esc(email)}</b>. It works for 15 minutes. Check spam too.`, field("cd", "6-digit code", "text", 'inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]*"') + pwField("pw", "New password (8 or more characters)", "new-password"), "Set new password", `<p style="text-align:center;margin:14px 0 0"><a href="#" id="again">Send a new code</a></p>`));
      if (stage === 2) $("#again").onclick = async (e) => { e.preventDefault(); try { await api("/auth/forgot", { method: "POST", body: { email } }); toast("New code sent"); } catch (x) { toast(x.message); } };
      wireAuth(async () => {
        if (stage === 1) { email = $("#em").value.trim(); need(emailRx.test(email), "Enter a valid email address."); await api("/auth/forgot", { method: "POST", body: { email } }); stage = 2; draw(); return; }
        need(/^\d{6}$/.test($("#cd").value.trim()), "Enter the 6-digit code from the email."); need($("#pw").value.length >= 8, "Use at least 8 characters for your password.");
        afterLogin(await api("/auth/reset", { method: "POST", body: { email, code: $("#cd").value.trim(), password: $("#pw").value } }), "Password changed. You are logged in.");
      });
    };
    draw();
  }


  // ---- ME ----
  async function viewMe() {
    if (needLogin()) return;
    let u = session.user || {};
    try { const r = await api("/auth/me"); u = r.user; ls.set("oja_user", u); } catch {}
    if (!session.token) return;
    shell("me", `<h1>Hi ${esc((u.name || "").split(" ")[0] || "there")}</h1><p class="muted" style="margin:0">${esc(u.email)}</p>
      ${u.verified ? "" : `<div class="card warn"><b>Confirm your email</b><p class="small" style="margin:4px 0">We sent a 6-digit code to ${esc(u.email)}. You need it to order or sell.</p><div class="row"><input id="vc" inputmode="numeric" maxlength="6" placeholder="6-digit code" style="flex:1;margin:0"><button class="btn primary" id="vgo">Confirm</button></div><p class="small"><a href="#" id="vre">Send a new code</a></p><div class="err small" id="verr" style="color:var(--bad)"></div></div>`}
      <div class="card" style="padding:4px 14px"><a class="line" href="#/orders" style="text-decoration:none;color:inherit;font-weight:600">My orders</a><a class="line" href="#/sell" style="text-decoration:none;color:inherit;font-weight:600">Sell on Shopaholic</a>${u.admin ? `<a class="line" href="#/admin" style="text-decoration:none;color:inherit;font-weight:600">Admin</a>` : ""}</div>
      <div class="card"><b>Change password</b><label class="f" for="op">Current password</label><input id="op" type="password" autocomplete="current-password"><label class="f" for="np">New password (8+ characters)</label><input id="np" type="password" autocomplete="new-password" minlength="8"><button class="btn" id="cpw">Change password</button></div>
      <button class="btn big" id="out">Log out</button><p style="text-align:center"><a href="#" id="del" class="small" style="color:var(--bad)">Delete my account</a></p>`);
    const vg = $("#vgo"); if (vg) { vg.onclick = async () => { try { await api("/auth/verify", { method: "POST", body: { code: $("#vc").value.trim() } }); toast("Email confirmed"); viewMe(); } catch (e) { $("#verr").textContent = e.message; } }; $("#vre").onclick = async (e) => { e.preventDefault(); try { await api("/auth/resend-verification", { method: "POST", body: {} }); toast("New code sent. Check spam too."); } catch (x) { toast(x.message); } }; }
    $("#cpw").onclick = async () => { try { await api("/auth/change-password", { method: "POST", body: { current: $("#op").value, password: $("#np").value } }); toast("Password changed"); $("#op").value = $("#np").value = ""; } catch (e) { toast(e.message); } };
    $("#out").onclick = async () => { try { await api("/auth/logout", { method: "POST", body: {} }); } catch {} session.clear(); location.hash = "#/"; };
    $("#del").onclick = async (e) => { e.preventDefault(); const p = prompt("Type your password to delete your account for good."); if (!p) return; try { await api("/auth/delete-account", { method: "POST", body: { password: p } }); session.clear(); toast("Account deleted"); location.hash = "#/"; } catch (x) { toast(x.message); } };
  }

  // ---- SELLER ----
  async function viewSell() {
    if (needLogin()) return;
    const r = await api("/seller/me");
    if (!r.shop) {
      const m = meta || (await loadMeta());
      shell("me", `<p style="margin:0"><a href="#/me">← Back</a></p><h1>Open your shop</h1><p class="muted">It is free. Shopaholic takes ${Math.round((m.commission || 0.05) * 100)}% of each delivered sale. You are paid out by hand for now.</p>
        <form class="card" id="sf2" novalidate><label class="f" for="sn">Shop name</label><input id="sn" maxlength="50"><label class="f" for="sc">Town / city you ship from</label><input id="sc"><label class="f" for="ss">State</label><select id="ss"><option value="">Choose</option>${m.states.map((s) => `<option>${s}</option>`).join("")}</select><label class="f" for="sp">Phone number</label><input id="sp" inputmode="tel"><label class="f" for="sa">About your shop (optional)</label><textarea id="sa" maxlength="300"></textarea><div class="err small" id="serr" style="color:var(--bad);min-height:20px"></div><button class="btn primary big">Open my shop</button></form>`);
      $("#sf2").onsubmit = async (e) => { e.preventDefault(); try { await api("/seller/shop", { method: "POST", body: { name: $("#sn").value, city: $("#sc").value, state: $("#ss").value, phone: $("#sp").value, about: $("#sa").value } }); toast("Your shop is open"); viewSell(); } catch (x) { $("#serr").textContent = x.message; } };
      return;
    }
    const s = r.shop, st = r.stats;
    shell("me", `<p style="margin:0"><a href="#/me">← Back</a></p><h1>${esc(s.name)} ${s.verified ? `<span class="badge verified">✓ Verified</span>` : ""}</h1>
      <div class="statgrid"><div class="stat"><b>${st.toShip}</b><span class="small muted">To ship</span></div><div class="stat"><b>${st.products}</b><span class="small muted">Products</span></div><div class="stat"><b>${money(st.earned)}</b><span class="small muted">Earned (after ${Math.round(5)}% fee)</span></div><div class="stat"><b>${money(st.pending)}</b><span class="small muted">Waiting for delivery</span></div></div>
      <p class="small muted">Payouts are done by hand. Contact support to be paid what you have earned.</p>
      <a class="btn primary big" href="#/sell/new" style="display:block;text-align:center;text-decoration:none">+ Add a product</a>
      <h2>Orders</h2><div id="so"><div class="sk"></div></div><h2>Your products</h2><div id="sp2"><div class="sk"></div></div>`);
    const [o, p] = await Promise.all([api("/seller/orders"), api("/seller/products")]);
    $("#so").innerHTML = o.items.length ? o.items.map((i) => `<div class="card"><div class="line" style="border:0"><img src="${img(i.image)}" alt=""><div class="x"><b style="font-size:14px">${esc(i.title)}</b><div class="meta">${i.qty} × ${money(i.price)} · ${i.method === "cod" ? "Pay on delivery" : i.paid ? "Paid" : "Unpaid"}</div><div class="small">${esc(i.ship.name)}, ${esc(i.ship.phone)}<br>${esc(i.ship.street)}, ${esc(i.ship.city)}, ${esc(i.ship.state)}</div></div></div>${i.fulfilment === "placed" ? `<button class="btn primary" data-st="shipped" data-i="${i.id}">Mark as shipped</button>` : i.fulfilment === "shipped" ? `<button class="btn primary" data-st="delivered" data-i="${i.id}">Mark as delivered</button>` : statusChip(i.fulfilment)}</div>`).join("") : `<p class="muted">No orders yet.</p>`;
    $("#so").onclick = async (e) => { const b = e.target.closest("[data-st]"); if (!b) return; b.disabled = true; try { await api(`/seller/items/${b.dataset.i}/status`, { method: "POST", body: { status: b.dataset.st } }); viewSell(); } catch (x) { toast(x.message); b.disabled = false; } };
    $("#sp2").innerHTML = p.products.length ? p.products.map((x) => `<div class="card"><div class="line" style="border:0"><img src="${img(x.image)}" alt=""><div class="x"><b style="font-size:14px">${esc(x.title)}</b><div class="meta">${money(x.basePrice)} · ${x.stock} in stock · ${x.sold} sold</div>${x.hidden ? `<div class="small" style="color:var(--bad)">Hidden after reports. Contact support.</div>` : ""}<a class="btn" href="#/sell/edit/${x.id}" style="margin-top:6px;text-decoration:none;display:inline-block">Edit</a></div></div></div>`).join("") : `<p class="muted">Add your first product.</p>`;
  }
  function resizeImage(file, max = 900) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file), im = new Image();
      im.onload = () => { const k = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement("canvas"); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext("2d").drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        let q = 0.85; const go = () => { const d = c.toDataURL("image/jpeg", q); if (d.length * 0.75 > 290 * 1024 && q > 0.3) { q -= 0.12; return go(); } resolve(d); }; go(); };
      im.onerror = () => reject(new Error("That file is not a photo we can open.")); im.src = url;
    });
  }
  async function viewProductForm(id) {
    if (needLogin()) return;
    const m = meta || (await loadMeta());
    let cur = { title: "", description: "", category: "", basePrice: "", wasPrice: "", dealPrice: "", stock: "", images: [] };
    if (id) { const { products } = await api("/seller/products"); cur = products.find((x) => x.id === Number(id)) || cur; }
    let imgs = [...(cur.images || [])];
    const v = (x) => (x == null ? "" : x);
    const k = (x) => (x ? x / 100 : "");
    shell("me", `<p style="margin:0"><a href="#/sell">← Back</a></p><h1>${id ? "Edit product" : "Add a product"}</h1>
      <form class="card" id="pf" novalidate><b>Photos (up to 6)</b><div class="thumb-edit" id="te"></div><input type="file" id="pfile" accept="image/*" multiple>
        <label class="f" for="pt">Title</label><input id="pt" maxlength="120" value="${esc(cur.title)}"><label class="f" for="pc">Category</label><select id="pc"><option value="">Choose</option>${m.categories.map((c) => `<option value="${c.id}" ${c.id === cur.category ? "selected" : ""}>${c.icon} ${esc(c.name)}</option>`).join("")}</select>
        <label class="f" for="pd">Description</label><textarea id="pd" maxlength="2000">${esc(cur.description)}</textarea>
        <div class="row" style="margin:0"><div style="flex:1"><label class="f" for="pp">Price (₦)</label><input id="pp" inputmode="numeric" value="${k(cur.basePrice)}"></div><div style="flex:1"><label class="f" for="ps">In stock</label><input id="ps" inputmode="numeric" value="${v(cur.stock)}"></div></div>
        <label class="f" for="pw">Old price to show crossed out (₦, optional)</label><input id="pw" inputmode="numeric" value="${k(cur.wasPrice)}">
        <div class="row" style="margin:0"><div style="flex:1"><label class="f" for="pdl">Deal price (₦, optional)</label><input id="pdl" inputmode="numeric" value="${k(cur.dealPrice)}"></div><div style="flex:1"><label class="f" for="ph">Deal lasts (hours)</label><input id="ph" inputmode="numeric" value="24"></div></div>
        <div class="err small" id="perr" style="color:var(--bad);min-height:20px" role="alert"></div><button class="btn primary big" id="psave">Save product</button>${id ? `<button type="button" class="btn big" id="pdel" style="margin-top:8px">Remove product</button>` : ""}</form>`);
    const drawT = () => { $("#te").innerHTML = imgs.map((i, n) => `<div><img src="${img(i)}" alt=""><button type="button" data-rm="${n}" aria-label="Remove photo">×</button></div>`).join(""); };
    drawT(); $("#te").onclick = (e) => { const b = e.target.closest("[data-rm]"); if (b) { imgs.splice(Number(b.dataset.rm), 1); drawT(); } };
    $("#pfile").onchange = async (e) => { const err = $("#perr"); err.textContent = ""; for (const f of [...e.target.files].slice(0, 6 - imgs.length)) { try { const d = await resizeImage(f); const r = await api("/seller/images", { method: "POST", body: { dataUrl: d } }); imgs.push(r.id); drawT(); } catch (x) { err.textContent = x.message; } } e.target.value = ""; };
    $("#pf").onsubmit = async (e) => { e.preventDefault(); const btn = $("#psave"); btn.disabled = true; $("#perr").textContent = "";
      const body = { title: $("#pt").value, category: $("#pc").value, description: $("#pd").value, price: $("#pp").value, stock: $("#ps").value, wasPrice: $("#pw").value, dealPrice: $("#pdl").value, dealHours: $("#ph").value, images: imgs };
      try { await api(id ? "/seller/products/" + id : "/seller/products", { method: id ? "PUT" : "POST", body }); toast("Saved"); location.hash = "#/sell"; } catch (x) { $("#perr").textContent = x.message; btn.disabled = false; } };
    const d = $("#pdel"); if (d) d.onclick = async () => { if (!confirm("Remove this product?")) return; await api("/seller/products/" + id, { method: "DELETE" }); toast("Removed"); location.hash = "#/sell"; };
  }

  // ---- ADMIN ----
  async function viewAdmin() {
    if (needLogin()) return;
    shell("me", `<p style="margin:0"><a href="#/me">← Back</a></p><h1>Admin</h1><div id="ad"><div class="sk"></div></div>`);
    const [o, s, rp, cp] = await Promise.all([api("/admin/overview"), api("/admin/shops"), api("/admin/reports"), api("/admin/coupons")]);
    $("#ad").innerHTML = `<div class="statgrid"><div class="stat"><b>${o.users}</b>Users</div><div class="stat"><b>${o.shops}</b>Shops (${o.verifiedShops} verified)</div><div class="stat"><b>${o.products}</b>Products</div><div class="stat"><b>${o.orders}</b>Orders · ${money(o.gmv)}</div></div>
      <h2>Reported listings</h2>${rp.reports.length ? rp.reports.map((r) => `<div class="card"><b>${esc(r.title)}</b> <span class="small muted">${esc(r.shop)} · ${r.people} report(s)${r.hidden ? " · hidden" : ""}</span><div class="small">${r.reasons.map(esc).join("; ")}</div><div class="row" style="margin-top:6px"><button class="btn" data-ra="${r.hidden ? "restore" : "hide"}" data-id="${r.id}">${r.hidden ? "Restore" : "Hide"}</button></div></div>`).join("") : `<p class="muted">No open reports.</p>`}
      <h2>Shops</h2>${s.shops.map((x) => `<div class="card"><b>${esc(x.name)}</b> <span class="small muted">${esc(x.city)}, ${esc(x.state)} · ${x.products} products · ${esc(x.email)}</span><div class="row" style="margin-top:6px"><button class="btn" data-sv="${x.id}" data-v="${!x.verified}">${x.verified ? "Remove verified" : "Verify"}</button><button class="btn" data-sa="${x.id}" data-v="${!x.active}">${x.active ? "Switch off" : "Switch on"}</button></div></div>`).join("") || `<p class="muted">No shops yet.</p>`}
      <h2>Discount codes</h2>${cp.coupons.map((c) => `<div class="small">${esc(c.code)}: ${c.percent ? c.percent + "% off" : money(c.amount) + " off"}, used ${c.used}${c.max_uses ? "/" + c.max_uses : ""}</div>`).join("")}
      <form class="card" id="cf2"><b>New code</b><div class="row" style="margin:0"><input id="kc" placeholder="CODE" style="flex:1"><input id="kp" placeholder="% off" inputmode="numeric" style="width:90px"><input id="ka" placeholder="or ₦ off" inputmode="numeric" style="width:100px"></div><div class="row" style="margin:0"><input id="km" placeholder="Min spend ₦" inputmode="numeric" style="flex:1"><input id="ku" placeholder="Max uses" inputmode="numeric" style="flex:1"><input id="kd" placeholder="Days valid" inputmode="numeric" style="flex:1"></div><div class="err small" id="kerr" style="color:var(--bad)"></div><button class="btn primary">Save code</button><p class="small muted">Codes are paid for by Shopaholic. The seller still earns the full price.</p></form>`;
    $("#ad").onclick = async (e) => { const t = e.target.closest("button"); if (!t) return; try { if (t.dataset.ra) await api("/admin/reports/resolve", { method: "POST", body: { id: Number(t.dataset.id), action: t.dataset.ra } }); else if (t.dataset.sv) await api("/admin/shops/" + t.dataset.sv, { method: "POST", body: { verified: t.dataset.v === "true" } }); else if (t.dataset.sa) await api("/admin/shops/" + t.dataset.sa, { method: "POST", body: { active: t.dataset.v === "true" } }); else return; viewAdmin(); } catch (x) { toast(x.message); } };
    $("#cf2").onsubmit = async (e) => { e.preventDefault(); try { await api("/admin/coupons", { method: "POST", body: { code: $("#kc").value, percent: $("#kp").value, amount: $("#ka").value, minSpend: $("#km").value, maxUses: $("#ku").value, days: $("#kd").value } }); toast("Saved"); viewAdmin(); } catch (x) { $("#kerr").textContent = x.message; } };
  }

  // ---- ROUTER ----
  const routes = [
    [/^$/, viewHome], [/^deals$/, () => viewBrowse({ deal: true })], [/^new$/, () => viewBrowse({ sort: "new", title: "New arrivals" })], [/^top$/, () => viewBrowse({ sort: "popular", title: "Top picks" })], [/^shops$/, viewShops], [/^cat\/(\w+)$/, (m) => viewBrowse({ cat: m[1] })], [/^search\/([^~]+)(?:~(\w+))?$/, (m) => viewBrowse({ q: decodeURIComponent(m[1]), cat: m[2] || "" })],
    [/^p\/(\d+)$/, (m) => viewProduct(m[1])], [/^cart$/, viewCart], [/^checkout$/, viewCheckout], [/^orders$/, viewOrders], [/^order\/(\d+)$/, (m) => viewOrder(m[1])], [/^pay\/(\d+)(?:\?.*)?$/, (m) => viewPay(m[1])],
    [/^shop\/([\w-]+)$/, (m) => viewShop(m[1])], [/^me$/, viewMe], [/^login$/, viewLogin], [/^signup$/, viewSignup], [/^forgot$/, viewForgot],
    [/^sell$/, viewSell], [/^sell\/new$/, () => viewProductForm()], [/^sell\/edit\/(\d+)$/, (m) => viewProductForm(m[1])], [/^admin$/, viewAdmin],
  ];
  async function route() {
    const h = (location.hash || "#/").replace(/^#\/?/, "");
    for (const [re, fn] of routes) { const m = re.exec(h); if (m) { window.scrollTo(0, 0); try { await fn(m); } catch (e) { if (e.status === 401) { session.clear(); sessionStorage.setItem("oja_next", location.hash); location.hash = "#/login"; return; } app.insertAdjacentHTML("beforeend", `<div class="card warn" style="margin-top:12px">${esc(e.message)}</div>`); } return; }
    }
    shell("home", `<div class="empty">That page does not exist.<br><br><a class="btn primary" href="#/">Go home</a></div>`);
  }
  window.addEventListener("hashchange", route);
  window.addEventListener("online", route); window.addEventListener("offline", route);
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("/sw.js").catch(() => {});
  loadMeta().finally(route);
})();
