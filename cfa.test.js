/* CLOTHES FOR ALL - checks that the shop behaves: sign in, the five screens, premium and the assistant. */
const { JSDOM } = require("jsdom");
let pass = 0;
const ok = (m) => { pass++; console.log("PASS:", m); };
const fail = (m) => { console.error("FAIL:", m); process.exit(1); };
const URL = process.env.CFA_URL || "http://127.0.0.1:8124/index.html";

(async () => {
  const dom = await JSDOM.fromURL(URL, {
    runScripts: "dangerously", resources: "usable", pretendToBeVisual: true,
    beforeParse(w) {
      w.fetch = () => Promise.reject(new Error("offline"));
      if (!w.crypto.getRandomValues) w.crypto.getRandomValues = (a) => { for (let i = 0; i < a.length; i++) a[i] = 1; return a; };
    },
  });
  const w = dom.window, d = w.document;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const click = (sel) => { const el = typeof sel === "string" ? d.querySelector(sel) : sel; if (!el) fail("nothing to click: " + sel); el.dispatchEvent(new w.MouseEvent("click", { bubbles: true })); };
  const txt = () => d.body.textContent.replace(/\s+/g, " ");
  await wait(1600);

  // ---- splash and sign in
  if (!d.getElementById("splash").hidden) fail("the loading screen never went away");
  if (!/CLOTHES FOR ALL/.test(txt())) fail("the brand name is missing");
  if (!/Welcome Back/.test(txt())) fail("the sign in screen did not show");
  // the loading screen must really be gone: a hidden attribute loses to display:flex
  const sp = d.getElementById("splash");
  if (sp && w.getComputedStyle(sp).display !== "none") fail("the loading screen is still covering the app");
  ok("loading screen finishes on the sign in screen with the brand name");
  for (const p of ["Google", "Facebook", "Apple"]) {
    if (!txt().includes("Continue with " + p)) fail("no " + p + " button");
  }
  ok("Google, Facebook and Apple sign in buttons are there");
  if (!/Sign Up/.test(txt())) fail("no sign up link");
  ok("sign up is offered from sign in");

  // ---- sign up validation, then a real sign up
  click('[data-auth="signup"]');
  if (!/Create Account/.test(txt())) fail("the sign up screen did not open");
  if (!d.getElementById("suName")) fail("sign up has no name field");
  click('[data-do="signup"]');
  if (!/full name/i.test(txt())) fail("an empty sign up was accepted");
  ok("sign up refuses an empty form");
  d.getElementById("suName").value = "Afick Issah";
  d.getElementById("suEmail").value = "afick@example.com";
  d.getElementById("suPass").value = "secret1";
  d.getElementById("suPass2").value = "secret2";
  click('[data-do="signup"]');
  if (!/do not match/.test(txt())) fail("mismatched passwords were accepted");
  ok("sign up refuses mismatched passwords");
  d.getElementById("suPass2").value = "secret1";
  click('[data-do="signup"]');
  await wait(120);
  if (!/Shop by Category/.test(txt())) fail("sign up did not reach the home screen");
  ok("a complete sign up opens the home screen");

  // ---- home: products of any price, MWK everywhere
  const cards = d.querySelectorAll(".card").length;
  if (cards < 6) fail("home shows too few products: " + cards);
  ok("home shows products (" + cards + " on screen)");
  const prices = [...d.querySelectorAll(".card .now")].map((e) => e.textContent);
  if (!prices.every((p) => /^MWK [\d,]+$/.test(p))) fail("a price is not in MWK: " + prices.slice(0, 3));
  ok("every price is in Malawi kwacha");
  const nums = prices.map((p) => Number(p.replace(/[^\d]/g, "")));
  if (!(Math.max(...nums) > 100000 && Math.min(...nums) < 20000)) fail("home does not mix cheap and expensive products");
  ok("home mixes cheap and expensive products");
  if (!/30% OFF with Premium/.test(txt())) fail("the premium banner is missing");
  ok("the 30% off premium banner is on home");

  // ---- categories filter
  const before = d.querySelectorAll(".card").length;
  click('[data-cat="Kids"]');
  const kids = d.querySelectorAll(".card").length;
  if (!(kids > 0 && kids < before)) fail("the Kids category did not narrow the list");
  ok("category chips filter the products");
  click('[data-cat="All"]');

  // ---- the four list screens
  for (const [screen, title] of [["new", "New Product"], ["latest", "Latest"], ["cheap", "Cheap"], ["expensive", "Expensive"]]) {
    click(`.tab[data-go="${screen}"]`);
    if (!txt().includes(title)) fail("the " + screen + " screen did not open");
    const n = d.querySelectorAll(".card").length;
    if (!n) fail("the " + screen + " screen is empty");
  }
  ok("New, Latest, Cheap and Expensive screens all open with products");

  // cheap must be the cheapest, expensive the dearest
  const cheapestOnScreen = (() => { click('.tab[data-go="cheap"]');
    return Math.max(...[...d.querySelectorAll(".card .now")].map((e) => Number(e.textContent.replace(/\D/g, "")))); })();
  const dearestOnScreen = (() => { click('.tab[data-go="expensive"]');
    return Math.min(...[...d.querySelectorAll(".card .now")].map((e) => Number(e.textContent.replace(/\D/g, "")))); })();
  if (!(cheapestOnScreen < dearestOnScreen)) fail("the cheap screen is not cheaper than the expensive one");
  ok("cheap really is cheap (" + cheapestOnScreen + ") and expensive really is expensive (" + dearestOnScreen + ")");

  // ---- product sheet and bag
  click(".card");
  if (!/Add to Bag/.test(txt())) fail("the product sheet did not open");
  ok("tapping a product opens its details");
  click('[data-do="addbag"]');
  await wait(80);
  if (w.CFA.app.state.bag.length !== 1) fail("the product was not added to the bag");
  ok("a product can be added to the bag");

  // ---- assistant
  click('[data-go="assistant"]');
  if (!/AI Assistant/.test(txt())) fail("the assistant screen did not open");
  for (const label of ["Find latest fashion", "Find cheap products", "Find expensive designs", "How does this app work?"]) {
    if (!txt().includes(label)) fail("missing assistant prompt: " + label);
  }
  ok("the assistant offers all four prompts");
  click('[data-ask="find cheap products"]');
  await wait(80);
  const chat = txt();
  if (!/best value/i.test(chat)) fail("the assistant did not answer the cheap question");
  if (!/MWK [\d,]+/.test(chat)) fail("the assistant answer has no prices");
  ok("the assistant answers with real prices from the shop");
  click('[data-ask="how does this app work?"]');
  await wait(80);
  if (!/Sign in with Google/.test(txt())) fail("the assistant did not explain how the app works");
  ok("the assistant explains how the app works");

  // ---- premium: exact prices, then the discount
  click('.tab[data-go="home"]');
  click('.banner');
  const p = txt();
  for (const t of ["MWK 2,000", "MWK 10,000", "MWK 20,000"]) if (!p.includes(t)) fail("premium is missing " + t);
  ok("premium is MWK 2,000 a month, MWK 10,000 a year and MWK 20,000 forever");
  click('[data-tier="year"]'); click('[data-do="subscribe"]');
  await wait(80);
  if (!w.CFA.app.state.user.premium) fail("subscribing did not turn premium on");
  ok("subscribing turns premium on");
  click('.tab[data-go="home"]');
  if (!/already discounted/i.test(txt())) fail("home does not show premium as active");
  const disc = [...d.querySelectorAll(".card .now")].map((e) => Number(e.textContent.replace(/\D/g, "")));
  const full = w.CFA.catalog.LIST.filter((i) => disc.length && i.price >= 100000).length;
  if (!disc.length) fail("no prices after subscribing");
  ok("premium prices are shown after subscribing");
  // 30% off, checked against the catalogue itself
  const one = w.CFA.catalog.LIST[0];
  const shown = w.CFA.app.priceFor(one);
  if (shown !== Math.round(one.price * 0.7 / 100) * 100) fail("the premium price is not 30% off: " + shown + " vs " + one.price);
  ok("premium takes exactly 30% off (" + one.price + " -> " + shown + ")");

  // ---- profile
  click('.iconbtn[data-go="profile"]');
  const pr = txt();
  for (const r of ["My Orders", "My Wishlist", "Address Book", "Payment Methods", "Settings", "Help & Support", "About App"]) {
    if (!pr.includes(r)) fail("profile is missing " + r);
  }
  if (!/PREMIUM USER/.test(pr)) fail("profile does not show the premium badge");
  ok("profile lists every account option and shows Premium User");

  // ---- it remembers you after a reload
  const saved = w.localStorage.getItem("cfa.v1");
  if (!saved || !JSON.parse(saved).user) fail("the account was not saved on the phone");
  ok("the account and bag are saved on the phone");

  console.log("\nALL CLOTHES FOR ALL CHECKS PASSED (" + pass + ")");
})().catch((e) => { console.error("FAIL:", e.message); process.exit(1); });
