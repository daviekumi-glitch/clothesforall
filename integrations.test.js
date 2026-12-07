/* The parts that talk to the outside world: real Google sign in, the real AI, payment links,
   feedback, and the admin page that publishes products. Network calls are stubbed, so this runs
   offline and checks our own logic rather than Google's servers. */
const { JSDOM } = require("jsdom");
const BASE = process.env.CFA_BASE || "http://127.0.0.1:8124/";
let pass = 0;
const ok = (m) => { pass++; console.log("PASS:", m); };
const fail = (m) => { console.error("FAIL:", m); process.exit(1); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  /* ---------------------------------------------------------------- shop */
  const dom = await JSDOM.fromURL(BASE + "index.html", {
    runScripts: "dangerously", resources: "usable", pretendToBeVisual: true,
    beforeParse(w) {
      w.localStorage.setItem("cfa.v1", JSON.stringify({ user: { name: "Afick Issah", email: "a@b.com", premium: false }, bag: [], chat: [] }));
      w.crypto.getRandomValues = w.crypto.getRandomValues || ((a) => a);
      // the real product file, as the shop would fetch it
      const real = require("fs").readFileSync(__dirname + "/products.json", "utf8");
      const realFetch = w.fetch;
      w.fetch = (url, opts) => String(url).includes("products.json")
        ? Promise.resolve({ ok: true, json: () => Promise.resolve(JSON.parse(real)) })
        : realFetch(url, opts);
    },
  });
  const w = dom.window, d = w.document;
  await wait(1600);
  const X = w.CFAIntegrations;
  if (!X) fail("the integrations module did not load");

  // products.json drives the shop
  const shown = w.CFA.catalog.LIST.length;
  if (shown < 20) fail("products.json did not reach the shop: " + shown);
  ok("the shop takes its products from products.json (" + shown + ")");

  // settings stay on the phone
  X.saveSettings({ googleClientId: "1234-abc.apps.googleusercontent.com", aiKey: "test-key" });
  if (X.settings().googleClientId !== "1234-abc.apps.googleusercontent.com") fail("settings were not saved");
  if (JSON.parse(w.localStorage.getItem("cfa.settings.v1")).aiKey !== "test-key") fail("settings not on the device");
  ok("keys are saved on this phone only");

  // Google: a real id_token carries the name and email
  const payload = w.btoa(JSON.stringify({ name: "Afick Issah", email: "afick@gmail.com", picture: "https://x/y.png" }));
  const jwt = "header." + payload.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") + ".sig";
  const who = X.decodeJwt(jwt);
  if (!who || who.email !== "afick@gmail.com" || who.name !== "Afick Issah") fail("could not read a Google id token");
  ok("a Google id token is read for name, email and picture");

  // Google refuses to start without a client id, with a message a person can act on
  const none = Object.assign({}, X.settings(), { googleClientId: "" });
  X.saveSettings({ googleClientId: "" });
  let said = "";
  await X.googleSignIn("").catch((e) => { said = e.message; });
  if (!/client ID/.test(said)) fail("no useful message without a client id: " + said);
  ok("Google sign in explains what is missing instead of failing silently");
  X.saveSettings(none);

  // the assistant refuses without a key rather than pretending
  X.saveSettings({ aiKey: "" });
  said = "";
  await X.askAI("what is cheap?").catch((e) => { said = e.message; });
  if (!/AI key/.test(said)) fail("the assistant did not ask for a key: " + said);
  ok("the assistant says a key is needed instead of making something up");

  // with a key it sends the stock to the model and returns the reply
  let sent = null;
  w.fetch = (url, opts) => {
    sent = { url: String(url), body: JSON.parse(opts.body) };
    return Promise.resolve({ ok: true, json: () => Promise.resolve({
      candidates: [{ content: { parts: [{ text: "Cheapest is the Baby Grow Set at MWK 4,200." }] } }] }) });
  };
  X.saveSettings({ aiKey: "k", aiProvider: "gemini", aiModel: "gemini-2.0-flash" });
  const answer = await X.askAI("what is cheap?", { list: w.CFA.catalog.LIST });
  if (!/4,200/.test(answer)) fail("the model answer was not returned");
  if (!sent.url.includes("gemini-2.0-flash") || !sent.url.includes("key=k")) fail("wrong endpoint: " + sent.url);
  if (!JSON.stringify(sent.body).includes("MWK")) fail("the stock list was not sent to the model");
  ok("the real assistant sends the live stock and returns the model's answer");

  // a failing AI must not leave the person with nothing
  w.fetch = () => Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({}) });
  said = "";
  await X.askAI("hi", { list: [] }).catch((e) => { said = e.message; });
  if (!/429/.test(said)) fail("a failed AI call was not reported: " + said);
  ok("a failed AI call reports the reason so the shop can fall back");

  // payment links
  X.saveSettings({ payLinkMonth: "https://pay.example/month" });
  if (X.payLink("month") !== "https://pay.example/month") fail("the month link was not read");
  if (X.payLink("year") !== "") fail("an unset plan should have no link");
  ok("each plan has its own checkout link");

  // feedback
  X.saveSettings({ feedbackWhatsApp: "265999228286", feedbackEmail: "shop@example.com" });
  const wa = X.feedbackWhatsAppLink("My order never arrived", { name: "Tadala", contact: "0999" });
  if (!wa.startsWith("https://wa.me/265999228286?text=")) fail("wrong WhatsApp link: " + wa);
  if (!decodeURIComponent(wa).includes("My order never arrived")) fail("the message is missing from the link");
  const mail = X.feedbackMailLink("Late delivery");
  if (!mail.startsWith("mailto:shop@example.com")) fail("wrong email link: " + mail);
  ok("feedback builds a real WhatsApp and email message");

  // the feedback screen refuses an empty complaint and accepts a real one
  w.CFA.app.state.screen = "feedback"; w.CFA.app.render();
  await wait(60);
  d.querySelector('[data-do="feedback-wa"]').click();
  await wait(60);
  if (!/write your message/i.test(d.body.textContent)) fail("an empty complaint was accepted");
  ok("the feedback screen refuses an empty complaint");
  const box = d.getElementById("fbMsg");
  if (!box) fail("no feedback box");
  box.value = "The shoes came two sizes too small.";
  d.querySelector('[data-do="feedback-wa"]').click();
  await wait(80);
  if (!/kept on this phone/i.test(d.body.textContent)) fail("a real complaint was not accepted");
  const savedFb = JSON.parse(w.localStorage.getItem("cfa.v1")).feedback;
  if (!savedFb || !savedFb.length) fail("the complaint was not kept on the phone");
  ok("a real complaint is sent and kept on the phone");

  // the developer setup screen saves what the owner pastes
  w.CFA.app.state.screen = "setup"; w.CFA.app.render();
  await wait(60);
  if (!d.getElementById("stGoogle") || !d.getElementById("stAiKey") || !d.getElementById("stPayMonth")) fail("setup fields missing");
  d.getElementById("stGoogle").value = "999-zzz.apps.googleusercontent.com";
  d.getElementById("stAiKey").value = "AIza-test";
  d.getElementById("stPayMonth").value = "https://pay.example/m";
  d.getElementById("stFbWa").value = "265111";
  d.querySelector('[data-do="save-setup"]').click();
  await wait(60);
  const s2 = X.settings();
  if (s2.googleClientId !== "999-zzz.apps.googleusercontent.com" || s2.aiKey !== "AIza-test") fail("setup did not save");
  if (s2.payLinkMonth !== "https://pay.example/m" || s2.feedbackWhatsApp !== "265111") fail("setup lost a field");
  ok("Developer Setup saves the client ID, AI key, payment link and feedback number");

  /* --------------------------------------------------------------- admin */
  const admin = await JSDOM.fromURL(BASE + "admin.html", {
    runScripts: "dangerously", resources: "usable", pretendToBeVisual: true,
    beforeParse(w2) {
      w2.localStorage.clear();
      const real = require("fs").readFileSync(__dirname + "/products.json", "utf8");
      w2.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve(JSON.parse(real)) });
      w2.crypto.getRandomValues = w2.crypto.getRandomValues || ((a) => a);
    },
  });
  const aw = admin.window, ad = aw.document;
  await wait(700);
  if (!aw.CFAAdmin) fail("the admin page did not load");
  if (!ad.querySelectorAll(".item").length) fail("the admin page shows no products");
  ok("the admin page lists the shop's products (" + ad.querySelectorAll(".item").length + ")");

  // a bad price and a bad category must be corrected, not published
  const cleaned = aw.CFAAdmin.clean([{ id: "x", name: " Test ", cat: "Nope", kind: "nope", price: "-5", rating: "9", tags: ["new", "junk"] }]);
  if (cleaned[0].price !== 0) fail("a negative price was kept");
  if (cleaned[0].cat !== "Men" || cleaned[0].kind !== "tee") fail("a bad category or shape was kept");
  if (cleaned[0].rating !== 5) fail("a rating above five was kept");
  if (cleaned[0].tags.join() !== "new") fail("a junk tag was kept");
  if (cleaned[0].name !== "Test") fail("the name was not trimmed");
  ok("the admin cleans bad prices, categories, ratings and tags before publishing");

  // add and delete work
  const before = ad.querySelectorAll(".item").length;
  ad.querySelector('[data-act="add"]').click();
  await wait(60);
  if (ad.querySelectorAll(".item").length !== before + 1) fail("adding a product did not work");
  const lastDel = ad.querySelectorAll('[data-act="del"]');
  lastDel[lastDel.length - 1].click();
  await wait(60);
  if (ad.querySelectorAll(".item").length !== before) fail("deleting a product did not work");
  ok("products can be added and deleted");

  // the published file has the shape the shop reads
  const file = aw.CFAAdmin.asFile();
  if (!file.products || !file.products.length || !file.updated) fail("the published file is the wrong shape");
  if (!("price" in file.products[0] && "cat" in file.products[0])) fail("products are missing fields");
  ok("the published file is the products.json the shop reads");

  console.log("\nALL INTEGRATION CHECKS PASSED (" + pass + ")");
  process.exit(0);
})().catch((e) => { console.error("FAIL:", e && e.message); process.exit(1); });
