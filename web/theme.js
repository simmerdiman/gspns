// Theme: "auto" (default) = dark from sunset to sunrise in Novi Sad, or fixed "light" / "dark".
// Loaded in <head> so the page never flashes the wrong colours. Choice kept in localStorage gspns.theme.
(function () {
  const KEY = "gspns.theme", LAT = 45.2551, LON = 19.8452;
  const MODES = { auto: "themeAuto", light: "themeLight", dark: "themeDark" }, ORDER = ["auto", "light", "dark"];
  const tr = (k, v) => (window.I18N ? I18N.t(k, v) : k);
  const hooks = [];
  const ICONS = {
    auto: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" class="fill"/></svg>',
    light: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></svg>',
    dark: '<svg viewBox="0 0 24 24"><path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/></svg>',
  };
  let lastDark = null;
  const rad = Math.PI / 180;

  // Sunrise / sunset (ms) for the day containing `date` (sunrise equation, ~1 min accuracy).
  function sun(date) {
    const jd = date.getTime() / 864e5 + 2440587.5;
    const n = Math.round(jd - 2451545 - 0.0009 + LON / 360);
    const js = n + 0.0009 - LON / 360;
    const M = (357.5291 + 0.98560028 * js) % 360;
    const C = 1.9148 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 0.0003 * Math.sin(3 * M * rad);
    const lam = (M + C + 180 + 102.9372) % 360;
    const jt = 2451545 + js + 0.0053 * Math.sin(M * rad) - 0.0069 * Math.sin(2 * lam * rad);
    const dec = Math.asin(Math.sin(lam * rad) * Math.sin(23.4397 * rad));
    const w = Math.acos((Math.sin(-0.833 * rad) - Math.sin(LAT * rad) * Math.sin(dec)) / (Math.cos(LAT * rad) * Math.cos(dec)));
    const toMs = j => (j - 2440587.5) * 864e5;
    return { rise: toMs(jt - w / (2 * Math.PI)), set: toMs(jt + w / (2 * Math.PI)) };
  }
  function isNight(now = new Date()) {
    const s = sun(now);
    return now < s.rise || now > s.set;
  }
  function mode() { const m = localStorage.getItem(KEY); return MODES[m] ? m : "auto"; }
  function apply() {
    const m = mode(), dark = m === "dark" || (m === "auto" && isNight());
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    if (lastDark !== null && lastDark !== dark) hooks.forEach(f => f());
    lastDark = dark;
    const meta = document.querySelector('meta[name="theme-color"]');
    // the phone's status bar takes this colour; html.boot = the start screen is on, whose top edge is blue
    if (meta) meta.content = document.documentElement.classList.contains("boot") ? "#285aff" : dark ? "#0d0f1c" : "#f3f4fa";
    const b = document.getElementById("theme");
    if (b) {
      const ic = b.querySelector(".ic") || b;
      ic.innerHTML = ICONS[m];
      const s = sun(new Date()), hm = t => new Date(t).toLocaleTimeString(window.I18N ? I18N.locale : "ru-RU", { hour: "2-digit", minute: "2-digit" });
      b.title = tr(MODES[m]).replace(/^\S+\s/, "") + " · " + (m === "auto" ? tr("themeAutoTip", { set: hm(s.set), rise: hm(s.rise) }) : tr("themeTip"));
    }
  }
  function cycle() {
    localStorage.setItem(KEY, ORDER[(ORDER.indexOf(mode()) + 1) % ORDER.length]);
    apply();
  }
  apply();
  setInterval(apply, 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) apply(); });
  document.addEventListener("DOMContentLoaded", () => {
    const b = document.getElementById("theme");
    if (b) b.addEventListener("click", cycle);
    if (window.I18N) I18N.onChange(apply);
    apply();
  });
  window.Theme = { apply, cycle, mode, isNight, sun, onChange: f => hooks.push(f) };
})();
