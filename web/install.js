// On a phone the planner runs only as an installed home-screen app. In the phone's browser this
// shows the install steps instead (iPhone / Android / link opened inside Instagram, Telegram, ...).
// Computers use the planner right in the browser. ?app=1 skips the gate (testing).
"use strict";

(() => {
  // the interface does not zoom (the map has its own pinch zoom); iOS ignores user-scalable=no, so stop its gestures
  for (const ev of ["gesturestart", "gesturechange", "gestureend"]) document.addEventListener(ev, e => e.preventDefault(), { passive: false });
  let lastTouch = 0;
  document.addEventListener("touchend", e => {           // double tap outside the map must not zoom the page
    const now = Date.now();
    if (now - lastTouch < 320 && !e.target.closest("#map, #nav-map, input, textarea, select")) e.preventDefault();
    lastTouch = now;
  }, { passive: false });

  // iPhone home-screen app with a see-through status bar: iOS often lays the page out shorter by the height of that bar
  // (47-59 points), leaving an empty strip at the bottom. Measured, not assumed: 0 whenever the page fills the screen.
  function bottomGap() {
    const root = document.documentElement;
    let h = window.innerHeight;
    if (document.body) {
      const probe = document.createElement("div");
      probe.style.cssText = "position:fixed;top:0;bottom:0;left:0;width:0;visibility:hidden";
      document.body.append(probe);
      h = probe.getBoundingClientRect().height;
      probe.remove();
    }
    const gap = Math.round(screen.height - h), upright = window.innerWidth < window.innerHeight;
    const v = upright && gap >= 20 && gap <= 70 ? gap + "px" : "0px";
    if (root.style.getPropertyValue("--gap") === v) return;
    root.style.setProperty("--gap", v);
    if (document.body) setTimeout(() => window.dispatchEvent(new Event("resize")), 50);       // maps take their new size
  }
  // Measured only while the start screen covers everything, then left alone: --gap must not change the page height
  // (iOS answers by resizing the page, which would change --gap again, and the screen jumps).
  if (navigator.standalone === true) {
    document.documentElement.classList.add("ios-app");
    document.addEventListener("DOMContentLoaded", bottomGap);
    for (const ms of [400, 1200]) setTimeout(bottomGap, ms);
    window.addEventListener("orientationchange", () => setTimeout(bottomGap, 500));
  }

  const ua = navigator.userAgent;
  const standalone = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches ||
    matchMedia("(display-mode: fullscreen)").matches || matchMedia("(display-mode: minimal-ui)").matches;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const android = /Android/.test(ua);
  const inApp = /Instagram|FBAN|FBAV|FB_IAB|FBIOS|Line\/|Twitter|TikTok|musical_ly|Bytedance|Snapchat|Pinterest|LinkedInApp|GSA\/|Telegram|VKClient|OKApp|YaBrowser\/.*Mobile.*YaApp|Viber/i.test(ua)
    || (android && /; wv\)/.test(ua));
  if (/[?&]app=1\b/.test(location.search)) try { localStorage.setItem("gspns.nogate", "1"); } catch { /* private */ }
  let bypass = false;
  try { bypass = localStorage.getItem("gspns.nogate") === "1"; } catch { /* private */ }
  const gate = (ios || android) && !standalone && !bypass;
  window.INSTALL_GATE = gate;
  if (!gate) return;
  document.documentElement.classList.add("gated");
  document.documentElement.classList.remove("boot");      // no start screen here
  if (window.Theme) Theme.apply();

  let deferred = null, installed = false, copied = false;
  window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); deferred = e; render(); });
  window.addEventListener("appinstalled", () => { installed = true; render(); });

  const SHARE = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7.5 7.5 12 3l4.5 4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 11H6.5A1.5 1.5 0 0 0 5 12.5v7A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-7a1.5 1.5 0 0 0-1.5-1.5H16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const ADD = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 8.5v7M8.5 12h7" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const SAFARI = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="m15.5 8.5-2 5-5 2 2-5z" fill="currentColor"/></svg>';

  function steps(list) {
    return `<ol class="inst-steps">${list.map((s, i) => `<li><span class="n">${i + 1}</span><span>${s}</span></li>`).join("")}</ol>`;
  }

  function render() {
    const box = document.getElementById("install");
    if (!box || !window.I18N) return;
    const T = I18N.t;
    let body;
    if (installed) {
      body = `<p class="inst-note">${T("instAfter")}</p>`;
    } else if (inApp) {
      const open = ios
        ? `<a class="inst-btn" href="x-safari-${location.href}">${SAFARI} Safari</a>`
        : `<a class="inst-btn" href="intent://${location.host}${location.pathname}#Intent;scheme=https;package=com.android.chrome;end">Chrome</a>`;
      body = `<p class="inst-warn">${T("instInApp")}</p>
        <p>${T(ios ? "instInAppIos" : "instInAppAnd", { icon: SAFARI })}</p>
        <div class="inst-row">${open}<button type="button" class="inst-btn ghost" id="inst-copy">${copied ? "✓" : ""} ${T("instCopy")}</button></div>
        ${copied ? `<p class="inst-note">${T("instCopied")}</p>` : ""}`;
    } else if (ios) {
      body = steps([T("instIos1", { icon: SHARE }), T("instIos2", { icon: ADD }), T("instIos3")]) +
        (/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua) ? "" : `<p class="inst-note small">${T("instIosOther")}</p>`);
    } else {
      body = (deferred ? `<button type="button" class="inst-btn big" id="inst-go">${ADD} ${T("instAndBtn")}</button>` : "") +
        steps([T("instAnd1"), T("instAnd2"), T("instIos3")]);
    }
    box.innerHTML = `<div class="inst-card">
      <img src="icon-192.png" alt="" class="inst-icon">
      <h1>${T("title")}</h1>
      <div class="inst-langs">${I18N.LANGS.map(l => `<button type="button" data-l="${l}" class="${l === I18N.lang ? "on" : ""}">${I18N.NAMES[l]}</button>`).join("")}</div>
      <p class="inst-why">${T("instWhy")}</p>
      <h2>${T("instTitle")}</h2>
      ${body}
      <p class="inst-after">${installed || inApp ? "" : T("instAfter")}</p>
      <p class="inst-unoff">${T("unofficial")}</p>
    </div>`;
    box.querySelectorAll(".inst-langs button").forEach(b => { b.onclick = () => I18N.set(b.dataset.l); });
    const go = document.getElementById("inst-go");
    if (go) go.onclick = async () => { deferred.prompt(); const r = await deferred.userChoice; deferred = null; if (r.outcome === "accepted") installed = true; render(); };
    const cp = document.getElementById("inst-copy");
    if (cp) cp.onclick = async () => {
      try { await navigator.clipboard.writeText(location.href.split("?")[0]); }
      catch { prompt(I18N.t("instCopy"), location.href.split("?")[0]); }
      copied = true; render();
    };
  }

  document.addEventListener("DOMContentLoaded", () => {
    document.getElementById("install").hidden = false;
    render();
    I18N.onChange(render);
  });
})();
