/*
 * Export Music – תוסף נגישות (מגירה צדדית) + באנר עוגיות + קישורים משפטיים
 * קובץ אחד, בלי תלויות. מוסיפים לפני </body>:
 *   <script src="em-a11y.js" defer></script>
 *
 * סקריפטים שיווקיים/סטטיסטיים (פיקסל פייסבוק, גוגל אנליטיקס) מוסיפים כך כדי שירוצו רק אחרי הסכמה:
 *   <script type="text/plain" data-consent="marketing"> ...קוד הפיקסל... </script>
 *   <script type="text/plain" data-consent="analytics" data-src="https://..."></script>
 */
(function () {
  "use strict";
  var D = document, H = D.documentElement;
  var LS = {
    get: function (k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) {} }
  };
  var PAGES = { a11y: "accessibility.html", privacy: "privacy.html" };
  var MAIL = "exportmusic4@gmail.com";

  /* ================= סגנון ================= */
  var NOT = ":not(.ema):not(.ema *):not(.emc):not(.emc *):not(.ema-tab):not(.ema-tab *)";
  var css = "" +
  ".ema-tab{position:fixed;left:0;top:30%;z-index:2147483000;width:52px;height:56px;border:0;border-radius:0 28px 28px 0;background:#E10600;color:#fff;display:flex;align-items:center;justify-content:center;cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,.45);padding:0 0 0 4px;transition:width .15s}" +
  ".ema-tab:hover{width:58px}.ema-tab svg{width:30px;height:30px}" +
  "@media(max-width:600px){.ema-tab{width:42px;height:50px}.ema-tab:hover{width:46px}.ema-tab svg{width:26px;height:26px}}" +
  ".ema :focus-visible,.ema-tab:focus-visible,.emc :focus-visible{outline:3px solid #ffbf00!important;outline-offset:2px!important}" +
  ".ema{position:fixed;top:0;left:0;bottom:0;z-index:2147483001;width:min(400px,100vw);background:#f2f3f5;color:#111;overflow-y:auto;overscroll-behavior:contain;box-shadow:6px 0 40px rgba(0,0,0,.55);font:16px/1.4 Arial,'Assistant',Helvetica,sans-serif;direction:rtl;text-align:right;letter-spacing:0;word-spacing:0;transform:translateX(-105%);transition:transform .22s ease,visibility .22s;visibility:hidden}" +
  ".ema.open{transform:none;visibility:visible}" +
  ".ema *{box-sizing:border-box;font-family:inherit;letter-spacing:0;word-spacing:0;line-height:1.35}" +
  ".ema-top{background:#000;color:#fff;padding:18px 18px 92px;text-align:center;position:relative;border-bottom:4px solid #E10600}" +
  ".ema-x{position:absolute;top:10px;left:10px;width:44px;height:44px;border:0;background:none;color:#fff;font-size:30px;line-height:1;cursor:pointer;border-radius:50%}" +
  ".ema-x:hover{background:#222}" +
  ".ema-ico{width:62px;height:62px;border-radius:50%;background:#fff;color:#000;margin:10px auto 12px;display:flex;align-items:center;justify-content:center}" +
  ".ema-ico svg{width:36px;height:36px}" +
  ".ema-top h2{margin:0;color:#fff;font:700 26px Arial,sans-serif}" +
  ".ema-top p{margin:6px 0 0;color:#ccc;font-size:14px}" +
  ".ema-body{padding:0 14px 20px;margin-top:-76px;position:relative}" +
  ".ema-card{background:#fff;border-radius:18px;padding:18px 16px 16px;margin-bottom:14px;box-shadow:0 2px 10px rgba(0,0,0,.06)}" +
  ".ema-card h3{margin:0 0 14px;font:700 18px Arial,sans-serif;color:#111}" +
  ".ema-g{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}" +
  ".ema-wide{grid-column:span 2}" +
  ".ema-t{min-height:108px;border:2px solid transparent;border-radius:14px;background:#f6f7f9;color:#111;cursor:pointer;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:10px 6px;font:600 14px Arial,sans-serif;text-align:center}" +
  ".ema-t:hover{border-color:#ddd}" +
  ".ema-c{width:44px;height:44px;border-radius:50%;background:#fff;border:1px solid #eee;display:flex;align-items:center;justify-content:center}" +
  ".ema-c svg{width:24px;height:24px;fill:none;stroke:#111;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}" +
  ".ema-t[aria-pressed=true]{background:#E10600;color:#fff;border-color:#E10600}" +
  ".ema-t[aria-pressed=true] .ema-c{background:#000;border-color:#000}.ema-t[aria-pressed=true] .ema-c svg{stroke:#fff}" +
  ".ema-st{min-height:108px;border-radius:14px;background:#f6f7f9;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:10px}" +
  ".ema-st b{font:600 14px Arial,sans-serif}" +
  ".ema-row{display:flex;align-items:center;gap:6px;width:100%;justify-content:center}" +
  ".ema-row button{width:38px;height:38px;flex:none;border-radius:50%;border:0;background:#000;color:#fff;font:700 22px/1 Arial,sans-serif;cursor:pointer;display:flex;align-items:center;justify-content:center}" +
  ".ema-row button:hover{background:#E10600}" +
  ".ema-row output{flex:1;min-width:0;background:#fff;border-radius:20px;padding:7px 4px;text-align:center;font-size:13px;color:#333}" +
  ".ema-sel{display:block;width:100%;margin-top:4px;padding:12px;border:2px solid #ddd;border-radius:12px;background:#fff;color:#111;font:16px Arial,sans-serif}" +
  ".ema-reset{display:block;width:100%;border:0;border-radius:14px;background:#000;color:#fff;font:700 17px Arial,sans-serif;padding:15px;cursor:pointer;margin:4px 0 12px}" +
  ".ema-reset:hover{background:#E10600}" +
  ".ema-links{display:flex;justify-content:center;flex-wrap:wrap;gap:6px 18px}" +
  ".ema-links a{color:#b00500;font-weight:700;text-decoration:underline}" +
  ".ema-dim{position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.35);display:none}" +
  ".ema-dim.on{display:block}" +
  ".ema-line{position:fixed;left:0;right:0;height:10px;background:#ffbf00;opacity:.55;pointer-events:none;z-index:2147482998;display:none;box-shadow:0 0 0 2px #000}" +
  "html.ema-guide .ema-line{display:block}" +
  ".ema-mask{position:fixed;left:0;right:0;pointer-events:none;z-index:2147482997;background:rgba(0,0,0,.65);display:none}" +
  "html.ema-mask .ema-mask{display:block}" +
  "html.ema-readable body *" + NOT + ":not(svg):not(svg *){font-family:Arial,'Assistant',Helvetica,sans-serif!important;-webkit-text-stroke:0!important}" +
  "html.ema-bold body *" + NOT + "{font-weight:700!important}" +
  "html.ema-cursor,html.ema-cursor *{cursor:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='48' height='48' viewBox='0 0 24 24'%3E%3Cpath d='M4 2l16 12-7 1 4 7-3 1-4-7-5 5z' fill='%23000' stroke='%23fff' stroke-width='1.2'/%3E%3C/svg%3E\") 4 2,auto!important}" +
  "html.ema-align body *" + NOT + "{text-align:right!important}" +
  "html.ema-dark body *" + NOT + "{background-color:#000!important;color:#ff0!important;border-color:#ff0!important;background-image:none!important;text-shadow:none!important;-webkit-text-stroke:0!important}" +
  "html.ema-dark body a" + NOT + "{color:#0ff!important;text-decoration:underline!important}" +
  "html.ema-light body *" + NOT + "{background-color:#fff!important;color:#000!important;border-color:#000!important;background-image:none!important;text-shadow:none!important;-webkit-text-stroke:0!important}" +
  "html.ema-light body a" + NOT + "{color:#0000ee!important;text-decoration:underline!important}" +
  "html.ema-mono body>*:not(.ema):not(.ema-tab):not(.emc):not(.ema-dim){filter:grayscale(1)!important}" +
  "html.ema-noimg body img" + NOT + "{opacity:0!important}html.ema-noimg body *" + NOT + "{background-image:none!important}" +
  "html.ema-hl body :is(h1,h2,h3,h4,h5,h6){outline:3px dashed #E10600!important;outline-offset:4px}" +
  "html.ema-hl body *" + NOT + ":focus{outline:4px solid #ffbf00!important;outline-offset:3px!important;box-shadow:0 0 0 7px #000!important}" +
  "html.ema-still *,html.ema-still *::before,html.ema-still *::after{animation:none!important;transition:none!important;scroll-behavior:auto!important}" +
  "html.ema-still .reel,html.ema-still .rtrack,html.ema-still .lreel{overflow-x:auto!important}" +
  "html.ema-links body a" + NOT + "{text-decoration:underline!important;outline:2px solid #ffbf00!important;outline-offset:2px;background-color:#000!important;color:#ffbf00!important}" +
  ".emc{position:fixed;left:12px;right:12px;bottom:12px;z-index:2147483002;max-width:620px;margin:0 auto;background:#fff;color:#111;border-top:6px solid #E10600;border-radius:12px;box-shadow:0 10px 40px rgba(0,0,0,.55);font:15px/1.5 Arial,'Assistant',sans-serif;direction:rtl;text-align:right;padding:18px 18px 16px;letter-spacing:0}" +
  ".emc[hidden]{display:none}" +
  ".emc h2{margin:0 0 6px;font:700 19px Arial,sans-serif;color:#111}" +
  ".emc p{margin:0 0 12px;color:#222;font-size:15px;line-height:1.5}" +
  ".emc a{color:#b00500;font-weight:700;text-decoration:underline}" +
  ".emc-row{display:flex;flex-wrap:wrap;gap:8px}" +
  ".emc-row button{flex:1 1 140px;min-height:46px;border-radius:8px;font:700 16px Arial,sans-serif;cursor:pointer;border:2px solid #111}" +
  ".emc-yes{background:#E10600;color:#fff;border-color:#E10600!important}" +
  ".emc-no{background:#fff;color:#111}" +
  ".emc-set{background:#111;color:#fff}" +
  ".emc-opts{border:1px solid #ddd;border-radius:8px;margin:0 0 12px;padding:4px 12px}" +
  ".emc-opts[hidden]{display:none}" +
  ".emc-opts label{display:flex;gap:10px;align-items:flex-start;padding:10px 0;border-bottom:1px solid #eee;cursor:pointer}" +
  ".emc-opts label:last-child{border-bottom:0}" +
  ".emc-opts input{width:22px;height:22px;flex:none;margin-top:2px;accent-color:#E10600}" +
  ".emc-opts b{display:block}.emc-opts small{color:#444;font-size:14px}" +
  ".em-legal{display:inline-flex;flex-wrap:wrap;gap:6px 14px;align-items:center;justify-content:center}" +
  ".em-legal a,.em-legal button{color:inherit;text-decoration:underline;background:none;border:0;font:inherit;cursor:pointer;padding:0}" +
  "@media (prefers-reduced-motion:reduce){.ema,.ema-tab{transition:none}}";

  var st = D.createElement("style");
  st.id = "em-a11y-style";
  st.textContent = css;
  D.head.appendChild(st);

  /* ================= אייקונים ================= */
  var PERSON = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="4.2" r="2.1" fill="currentColor"/><path d="M4.5 7.8L12 9.2l7.5-1.4M12 9.2v4.6m0 0l-3.4 7.2M12 13.8l3.4 7.2" stroke="currentColor" stroke-width="2.3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function ic(p) { return '<span class="ema-c" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false">' + p + "</svg></span>"; }
  var I = {
    readable: ic('<circle cx="12" cy="12" r="9"/><path d="M8.5 16l3.5-8 3.5 8M9.8 13h4.4"/>'),
    cursor: ic('<path d="M6 3l12 9-5.5 1 3 6-2.4 1.1-3-6L6 18z"/>'),
    spacing: ic('<path d="M7 5v8M10 5v8M13 5v8M16 5v8M4 18h16M7 16l-3 2 3 2M17 16l3 2-3 2"/>'),
    align: ic('<path d="M20 6H4M20 10h-9M20 14H4M20 18h-9"/>'),
    bold: ic('<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M9.5 8h3.2a2 2 0 0 1 0 4H9.5zM9.5 12h3.8a2 2 0 0 1 0 4H9.5z"/>'),
    light: ic('<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6L6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4L6 18M18 6l1.4-1.4"/>'),
    dark: ic('<circle cx="12" cy="12" r="9"/><path d="M12 7a5 5 0 0 1 0 10z"/>'),
    mono: ic('<circle cx="12" cy="12" r="9"/><path d="M12 3v18M12 7H6M12 11H3.4M12 15H3.8M12 19H6"/>'),
    guide: ic('<path d="M3 12h18"/><path d="M6 8h12M6 16h12" opacity=".35"/>'),
    mask: ic('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 14h18"/>'),
    noimg: ic('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 3l18 18"/>'),
    hl: ic('<path d="M4 7V5h4M20 7V5h-4M4 17v2h4M20 17v2h-4M8 12h8"/>'),
    still: ic('<circle cx="12" cy="12" r="9"/><path d="M10 9v6M14 9v6"/>'),
    links: ic('<path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1"/><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1"/>')
  };

  /* [שם, מצבים שמתבטלים כשמפעילים] */
  var T = {
    readable: ["גופן קריא"], cursor: ["סמן גדול"], spacing: ["מרווח אותיות"], align: ["יישור טקסט"], bold: ["עובי גופן"],
    light: ["ניגודיות בהירה", ["dark"]], dark: ["ניגודיות גבוהה", ["light"]], mono: ["מונוכרום"],
    guide: ["קו קריאה", ["mask"]], mask: ["מסכת קריאה", ["guide"]], noimg: ["הסתר תמונות"], hl: ["הדגש תוכן"],
    still: ["עצור אנימציות"], links: ["הדגש קישורים"]
  };
  function tile(k) { return '<button type="button" class="ema-t" data-k="' + k + '" aria-pressed="false">' + I[k] + "<span>" + T[k][0] + "</span></button>"; }
  function stepper(id, label) {
    return '<div class="ema-st ema-wide" role="group" aria-labelledby="' + id + '-l"><b id="' + id + '-l">' + label + "</b>" +
      '<div class="ema-row"><button type="button" data-step="' + id + '" data-d="1" aria-label="הגדלת ' + label + '">+</button>' +
      '<output id="' + id + '-o" aria-live="polite">ברירת מחדל</output>' +
      '<button type="button" data-step="' + id + '" data-d="-1" aria-label="הקטנת ' + label + '">−</button></div></div>';
  }

  /* ================= מצב ================= */
  var state = LS.get("em_a11y") || {};
  state.fs = +state.fs || 0;
  state.lh = +state.lh || 0;
  function save() { LS.set("em_a11y", state); }

  function zoomTarget() {
    return D.querySelector("[data-ema-zoom]") || D.querySelector(".wrap") || D.querySelector("main") || D.body;
  }
  var dyn = D.createElement("style");
  dyn.id = "ema-dyn";
  function applySteps() {
    var t = zoomTarget();
    if (t) t.style.zoom = state.fs ? String(1 + state.fs * 0.1) : "";
    var r = "";
    if (state.lh) r += "body *" + NOT + "{line-height:" + (1.3 + state.lh * 0.25).toFixed(2) + "!important}";
    if (state.spacing) r += "body *" + NOT + "{letter-spacing:.12em!important;word-spacing:.2em!important}";
    dyn.textContent = r;
    var o1 = D.getElementById("emfs-o"), o2 = D.getElementById("emlh-o");
    if (o1) o1.textContent = state.fs ? (100 + state.fs * 10) + "%" : "ברירת מחדל";
    if (o2) o2.textContent = state.lh ? "+" + state.lh : "ברירת מחדל";
  }
  function setT(k, on) {
    state[k] = !!on;
    H.classList.toggle("ema-" + k, !!on);
    var b = D.querySelector('.ema-t[data-k="' + k + '"]');
    if (b) b.setAttribute("aria-pressed", on ? "true" : "false");
  }

  /* ================= רכיבים ================= */
  var line = D.createElement("div"); line.className = "ema-line"; line.setAttribute("aria-hidden", "true");
  var maskT = D.createElement("div"); maskT.className = "ema-mask"; maskT.setAttribute("aria-hidden", "true"); maskT.style.top = "0";
  var maskB = D.createElement("div"); maskB.className = "ema-mask"; maskB.setAttribute("aria-hidden", "true"); maskB.style.bottom = "0";
  function track(y) {
    line.style.top = (y - 5) + "px";
    maskT.style.height = Math.max(0, y - 60) + "px";
    maskB.style.height = Math.max(0, innerHeight - y - 60) + "px";
  }
  track(innerHeight / 2);
  D.addEventListener("mousemove", function (e) { track(e.clientY); }, { passive: true });
  D.addEventListener("touchmove", function (e) { if (e.touches[0]) track(e.touches[0].clientY - 40); }, { passive: true });

  var tab = D.createElement("button");
  tab.type = "button";
  tab.className = "ema-tab";
  tab.setAttribute("aria-label", "פתיחת תפריט התאמות נגישות");
  tab.setAttribute("aria-expanded", "false");
  tab.setAttribute("aria-controls", "ema-drawer");
  tab.innerHTML = PERSON;

  var dim = D.createElement("div"); dim.className = "ema-dim"; dim.setAttribute("aria-hidden", "true");

  var drawer = D.createElement("div");
  drawer.className = "ema";
  drawer.id = "ema-drawer";
  drawer.setAttribute("role", "dialog");
  drawer.setAttribute("aria-modal", "true");
  drawer.setAttribute("aria-labelledby", "ema-title");
  drawer.innerHTML =
    '<div class="ema-top"><button type="button" class="ema-x" aria-label="סגירת תפריט הנגישות">×</button>' +
    '<div class="ema-ico">' + PERSON + "</div>" +
    '<h2 id="ema-title">התאמות נגישות</h2><p>פתיחה וסגירה מהמקלדת: Alt + A</p></div>' +
    '<div class="ema-body">' +
    '<section class="ema-card" aria-labelledby="ema-h1"><h3 id="ema-h1">מודולי תוכן</h3><div class="ema-g">' +
      stepper("emfs", "גודל גופן") + tile("readable") +
      stepper("emlh", "גובה שורה") + tile("cursor") +
      tile("spacing") + tile("align") + tile("bold") +
    "</div></section>" +
    '<section class="ema-card" aria-labelledby="ema-h2"><h3 id="ema-h2">מודולי צבע</h3><div class="ema-g">' +
      tile("light") + tile("dark") + tile("mono") +
    "</div></section>" +
    '<section class="ema-card" aria-labelledby="ema-h3"><h3 id="ema-h3">מודולי התמצאות</h3><div class="ema-g">' +
      tile("guide") + tile("mask") + tile("noimg") + tile("hl") + tile("still") + tile("links") +
    "</div></section>" +
    '<section class="ema-card" aria-labelledby="ema-h4"><h3 id="ema-h4"><label for="ema-skip">דלג אל</label></h3>' +
      '<select class="ema-sel" id="ema-skip"><option value="">בחרו אזור בעמוד…</option></select></section>' +
    '<button type="button" class="ema-reset">איפוס הגדרות</button>' +
    '<div class="ema-links"><a href="' + PAGES.a11y + '">הצהרת נגישות</a>' +
    '<a href="mailto:' + MAIL + "?subject=" + encodeURIComponent("פנייה בנושא נגישות באתר") + '">דיווח על בעיית נגישות</a></div>' +
    "</div>";

  function fillSkip() {
    var sel = drawer.querySelector("#ema-skip");
    var hs = D.querySelectorAll("h1, h2, footer, [role=contentinfo]");
    var n = 0;
    hs.forEach(function (h) {
      if (drawer.contains(h) || bar.contains(h) || h.closest("[hidden],[aria-hidden=true]")) return;
      var isFoot = h.tagName === "FOOTER" || h.getAttribute("role") === "contentinfo";
      var txt = isFoot ? "כותרת תחתונה" : (h.innerText || h.textContent).replace(/\s+/g, " ").trim();
      if (!txt) return;
      if (!h.id) h.id = "ema-sec-" + (n++);
      var o = D.createElement("option");
      o.value = h.id; o.textContent = txt.slice(0, 60);
      sel.appendChild(o);
    });
    sel.addEventListener("change", function () {
      var el = sel.value && D.getElementById(sel.value);
      if (!el) return;
      closeD(true);
      if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
      el.scrollIntoView({ block: "start" });
      el.focus({ preventScroll: true });
      sel.value = "";
    });
  }

  var lastFocus = null;
  function focusables() { return Array.prototype.slice.call(drawer.querySelectorAll("button,select,a[href]")); }
  function openD() {
    lastFocus = D.activeElement;
    drawer.classList.add("open");
    dim.classList.add("on");
    tab.setAttribute("aria-expanded", "true");
    setTimeout(function () { drawer.querySelector(".ema-x").focus(); }, 30);
  }
  function closeD(noReturn) {
    drawer.classList.remove("open");
    dim.classList.remove("on");
    tab.setAttribute("aria-expanded", "false");
    if (!noReturn) (lastFocus && lastFocus.focus && lastFocus !== D.body ? lastFocus : tab).focus();
  }
  function isOpen() { return drawer.classList.contains("open"); }

  tab.addEventListener("click", function () { isOpen() ? closeD() : openD(); });
  dim.addEventListener("click", function () { closeD(); });
  drawer.addEventListener("click", function (e) {
    var t = e.target.closest("button");
    if (!t) return;
    if (t.classList.contains("ema-x")) return closeD();
    if (t.dataset.step) {
      var d = +t.dataset.d;
      if (t.dataset.step === "emfs") state.fs = Math.max(-2, Math.min(6, state.fs + d));
      else state.lh = Math.max(0, Math.min(4, state.lh + d));
      applySteps(); save(); return;
    }
    if (t.classList.contains("ema-reset")) {
      Object.keys(T).forEach(function (k) { setT(k, false); });
      state = { fs: 0, lh: 0, still: false }; applySteps(); LS.del("em_a11y"); return;
    }
    if (t.dataset.k) {
      var k = t.dataset.k, on = !state[k];
      if (on && T[k][1]) T[k][1].forEach(function (x) { setT(x, false); });
      setT(k, on);
      if (k === "spacing") applySteps();
      save();
    }
  });
  D.addEventListener("keydown", function (e) {
    if (e.altKey && /^(a|A|ש)$/.test(e.key)) { e.preventDefault(); isOpen() ? closeD() : openD(); return; }
    if (!isOpen()) return;
    if (e.key === "Escape") { e.preventDefault(); closeD(); return; }
    if (e.key === "Tab") {
      var f = focusables(); if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && D.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && D.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });

  /* ================= באנר עוגיות ================= */
  var CONSENT_KEY = "em_consent", CONSENT_VER = 1;
  var consent = LS.get(CONSENT_KEY);
  if (consent && consent.v !== CONSENT_VER) consent = null;

  function runConsented() {
    if (!consent) return;
    D.querySelectorAll('script[type="text/plain"][data-consent]').forEach(function (s) {
      if (!consent[s.dataset.consent] || s.dataset.emRan) return;
      s.dataset.emRan = "1";
      var n = D.createElement("script");
      if (s.dataset.src) { n.src = s.dataset.src; n.async = true; } else { n.text = s.textContent; }
      s.parentNode.insertBefore(n, s.nextSibling);
    });
    try { D.dispatchEvent(new CustomEvent("em:consent", { detail: consent })); } catch (e) {}
  }
  window.emConsent = function () { return consent; };

  var bar = D.createElement("section");
  bar.className = "emc";
  bar.hidden = true;
  bar.setAttribute("aria-labelledby", "emc-t");
  bar.innerHTML =
    '<h2 id="emc-t">האתר משתמש בעוגיות 🍪</h2>' +
    '<p>אנחנו משתמשים בעוגיות ובאחסון מקומי בדפדפן שהכרחיים לפעולת האתר (למשל שמירת הגדרות הנגישות שלך). ' +
    'כלי מדידה ופרסום (כמו פיקסל פייסבוק) יפעלו רק אם אישרת. ' +
    'אפשר לשנות את הבחירה בכל רגע דרך "הגדרות עוגיות" בתחתית האתר. ' +
    'פרטים ב<a href="' + PAGES.privacy + '#cookies">מדיניות הפרטיות</a>.</p>' +
    '<div class="emc-opts" id="emc-opts" hidden>' +
    '<label><input type="checkbox" checked disabled><span><b>הכרחיות</b><small>שמירת הגדרות הנגישות ובחירת העוגיות שלך. תמיד פעילות.</small></span></label>' +
    '<label><input type="checkbox" id="emc-an"><span><b>סטטיסטיקה</b><small>מדידה כללית של כמות הביקורים והשימוש באתר.</small></span></label>' +
    '<label><input type="checkbox" id="emc-mk"><span><b>שיווק ופרסום</b><small>פיקסל פייסבוק ומדידת קמפיינים.</small></span></label>' +
    "</div>" +
    '<div class="emc-row">' +
    '<button type="button" class="emc-yes">אישור הכול</button>' +
    '<button type="button" class="emc-no">רק הכרחיות</button>' +
    '<button type="button" class="emc-set" aria-expanded="false" aria-controls="emc-opts">התאמה אישית</button>' +
    "</div>";

  function decide(an, mk) {
    consent = { v: CONSENT_VER, necessary: true, analytics: !!an, marketing: !!mk, date: new Date().toISOString() };
    LS.set(CONSENT_KEY, consent);
    bar.hidden = true;
    runConsented();
  }
  function showBar(withOpts, noFocus) {
    var opts = bar.querySelector("#emc-opts"), setB = bar.querySelector(".emc-set");
    bar.querySelector("#emc-an").checked = !!(consent && consent.analytics);
    bar.querySelector("#emc-mk").checked = !!(consent && consent.marketing);
    opts.hidden = !withOpts;
    setB.setAttribute("aria-expanded", withOpts ? "true" : "false");
    setB.textContent = withOpts ? "שמירת הבחירה" : "התאמה אישית";
    bar.hidden = false;
    if (!noFocus) bar.querySelector(withOpts ? "#emc-an" : ".emc-yes").focus();
  }
  window.emCookieSettings = function () { showBar(true); };
  D.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest(".em-cookie-link");
    if (t) { e.preventDefault(); showBar(true); }
  });
  bar.addEventListener("click", function (e) {
    var t = e.target.closest("button");
    if (!t) return;
    if (t.classList.contains("emc-yes")) return decide(true, true);
    if (t.classList.contains("emc-no")) return decide(false, false);
    if (t.classList.contains("emc-set")) {
      if (bar.querySelector("#emc-opts").hidden) showBar(true);
      else decide(bar.querySelector("#emc-an").checked, bar.querySelector("#emc-mk").checked);
    }
  });

  /* ================= קישורים משפטיים בפוטר (אם חסרים) ================= */
  function legalLinks() {
    var foot = D.querySelector("footer, [role=contentinfo]");
    if (!foot || foot.querySelector(".em-legal")) return;
    var w = D.createElement("span");
    w.className = "em-legal";
    w.innerHTML = '<a href="' + PAGES.a11y + '">הצהרת נגישות</a><a href="' + PAGES.privacy + '">מדיניות פרטיות</a>' +
      '<button type="button" class="em-cookie-link">הגדרות עוגיות</button>';
    foot.appendChild(D.createTextNode(" "));
    foot.appendChild(w);
  }

  /* ================= הפעלה ================= */
  function init() {
    D.head.appendChild(dyn);
    [line, maskT, maskB, tab, dim, drawer, bar].forEach(function (el) { D.body.appendChild(el); });
    Object.keys(T).forEach(function (k) { if (state[k]) setT(k, true); });
    if (state.still === undefined && window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) setT("still", true);
    applySteps();
    fillSkip();
    legalLinks();
    if (consent) runConsented(); else showBar(false, true);
  }
  if (D.readyState === "loading") D.addEventListener("DOMContentLoaded", init); else init();
})();
