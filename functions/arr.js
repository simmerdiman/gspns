// Live arrivals for one stop, part of the site (Cloudflare Pages Function): GET /arr?s=<nsmart station id>
// Asks the NSmart announcement service (the source of the JGSP Novi Sad passenger app), which does not answer
// browsers on other sites. Every stop is cached for 20 s, so many users at one stop cost one request to NSmart.
// Only a compact, read-only subset is returned.
const NSMART = "https://online.nsmart.rs/sr/najava-dolaska/";
const TTL = 20;

async function ask(id) {
  const body = `station_uid=${encodeURIComponent(id)}&ibfm=TS001831&direction=2&company_info_id=216&radius=`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await fetch(NSMART, {
      method: "POST", body,
      headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Requested-With": "XMLHttpRequest", "User-Agent": "A2B-NoviSad/1.0 (+live arrivals, cached 20 s)" },
    });
    if (!r.ok) throw new Error("nsmart " + r.status);
    const list = await r.json();
    if (!Array.isArray(list) || list[0] === false) return [];
    if (list[0] && list[0].just_coordinates === "1") {          // first answer of a session: no buses yet
      await new Promise(res => setTimeout(res, 700));
      continue;
    }
    return list.filter(e => e && e.seconds_left != null).map(e => {
      const v = (e.vehicles || [])[0] || {};
      const garage = String(e.garage_no || "");
      return {
        l: String(e.line_number || ""),          // line as passengers know it, e.g. "8"
        t: e.line_title || "",                   // direction / route title
        s: +e.seconds_left,                      // seconds until it reaches this stop
        b: e.stations_between ?? null,           // stops still to go
        live: /^\d+$/.test(garage),              // a real vehicle with GPS (else a timetable estimate)
        lat: v.lat ? +v.lat : null, lng: v.lng ? +v.lng : null,
      };
    });
  }
  return [];
}

export async function onRequestGet({ request, waitUntil }) {
  const id = new URL(request.url).searchParams.get("s") || "";
  if (!/^\d{1,6}$/.test(id)) return new Response("bad stop", { status: 400 });
  const key = new Request(new URL(`/arr?s=${id}`, request.url));
  let res = await caches.default.match(key);
  if (res) return res;
  let data;
  try { data = { at: Date.now(), buses: await ask(id) }; }
  catch (e) { data = { at: Date.now(), buses: [], error: String(e.message || e) }; }
  res = new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${data.error ? 5 : TTL}` } });
  waitUntil(caches.default.put(key, res.clone()));
  return res;
}
