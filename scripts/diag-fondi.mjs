// Diagnosi una tantum: come sono fatte le pagine ufficiali LUX IM (solo link e righe con ISIN, nessun dato riservato).
const UA = "FinanceDeskBot/1.0 (+uso interno consulenti)";
const get = async (u) => { const r = await fetch(u, { headers: { "user-agent": UA }, redirect: "follow" }); return { s: r.status, url: r.url, t: await r.text() }; };
const p = await get("https://www.bgfml.lu/site/home/prodotti/lux-im.html");
console.log("lista", p.s, p.url, p.t.length);
const hrefs = [...new Set([...p.t.matchAll(/href="([^"]+)"/g)].map((m) => m[1]))];
console.log("link:", hrefs.length); for (const h of hrefs.filter((h) => /lux|fond|compart|nav|quot|price|isin/i.test(h)).slice(0, 80)) console.log("  ", h);
console.log("ISIN nella lista:", (p.t.match(/LU\d{10}/g) || []).length);
const sc = [...p.t.matchAll(/<script[^>]+src="([^"]+)"/g)].map((m) => m[1]); console.log("script:", sc.slice(0, 15).join(" "));
const api = [...new Set([...p.t.matchAll(/["'](\/[^"']*(?:json|api|ajax|nav|quote)[^"']*)["']/gi)].map((m) => m[1]))]; console.log("possibili api:", api.slice(0, 20).join(" "));
const i = p.t.search(/LU\d{10}/); if (i > 0) console.log("intorno al primo ISIN:", p.t.slice(Math.max(0, i - 300), i + 600).replace(/\s+/g, " "));
console.log("robots:", (await get("https://www.bgfml.lu/robots.txt")).t.slice(0, 400));
