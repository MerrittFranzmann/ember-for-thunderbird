// Email trackers: the hidden pictures ("spy pixels") that tell a sender when, where and how often an email
// was opened, and the tracking added to links. Ember blocks the pictures and cleans the links while the
// rest of the email's pictures still load (Settings → Reading → Block email trackers).
//
// A picture is a tracker when its address matches a known tracking service below, or when it is made to
// be invisible (1×1, hidden, zero-sized): a picture nobody can see is only there to report the open.

/** A transparent 1×1 GIF: a blocked tracker keeps its place in the layout but loads nothing. */
export const BLANK_GIF = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

interface KnownTracker {
  name: string;
  /** Matched against the host name. */
  host?: RegExp;
  /** Matched against the path and query ("/track/open.php?u=1"). */
  path?: RegExp;
}

// Open-tracking addresses of mailing services and email trackers. Only the address that reports the open:
// these services' ordinary pictures (logos, product photos) are on other addresses and still load.
const KNOWN: KnownTracker[] = [
  { name: "Mailchimp", host: /(^|\.)list-manage\.com$/, path: /^\/track\/open/ },
  { name: "Mailchimp", host: /(^|\.)mandrillapp\.com$/, path: /^\/track\/open/ },
  { name: "SendGrid", path: /^\/wf\/open\b/ },
  { name: "HubSpot", host: /(^|\.)(hubspotemail\.net|hubspotfree\.net|hubspotlinks\.com|sidekickopen\d*\.com|signaux\.com|senal\.com|signale\.com|sigopn\.com|strk\d+\.com)$/, path: /^\/(e[1-3]t\/o|to?)\// },
  { name: "HubSpot", host: /^track\.hubspot\.com$/ },
  { name: "HubSpot", path: /^\/e[1-3]t\/o\// },
  { name: "Salesforce", host: /(^|\.)exct\.net$/, path: /^\/open\.aspx/i },
  { name: "Salesforce", path: /^\/open\.aspx\?/i },
  { name: "Salesforce", host: /(^|\.)salesloft\.com$/, path: /email_trackers/ },
  { name: "Oracle Eloqua", host: /(^|\.)t\.eloqua\.com$/ },
  { name: "Oracle Responsys", host: /(^|\.)rsys\d+\.net$/, path: /^\/pub\/as\b/ },
  { name: "Marketo", host: /(^|\.)(mktoresp|mktoweb|mktomail)\.com$/, path: /^\/trk\b/ },
  { name: "Campaign Monitor", host: /(^|\.)(createsend\d*\.com|cmail\d+\.com)$/, path: /^\/t\// },
  { name: "Constant Contact", path: /^\/on\.jsp\b/ },
  { name: "Klaviyo", host: /^trk\.klaviyo(mail)?\.com$/ },
  { name: "Amazon SES", host: /(^|\.)awstrack\.me$/, path: /^\/C?I0\// },
  { name: "Postmark", host: /(^|\.)pstmrk\.it$/, path: /^\/open/ },
  { name: "Brevo", path: /^\/tr\/op\// },
  { name: "Mailjet", host: /(^|\.)mjt\.lu$/, path: /^\/oo\// },
  { name: "SparkPost", host: /(^|\.)spgo\.io$/, path: /^\/q\// },
  { name: "ActiveCampaign", path: /^\/lt\.php\?(.*&)?l=open\b/ },
  { name: "Iterable", host: /(^|\.)iterable\.com$/, path: /^\/e\/eo\b/ },
  { name: "Customer.io", host: /(^|\.)(customer\.io|customeriomail\.com)$/, path: /^\/e\/o\// },
  { name: "Intercom", host: /(^|\.)(intercom\.io|intercom-mail\.com)$/, path: /^\/(via\/)?o\b/ },
  { name: "ConvertKit", host: /^open\.convertkit-mail\d*\.com$/ },
  { name: "Substack", host: /^eotrx\.substackcdn\.com$/ },
  { name: "Mixmax", host: /(^|\.)mixmax\.com$/, path: /track/ },
  { name: "Superhuman", host: /^r\.superhuman\.com$/ },
  { name: "Streak", host: /^mailfoogae\.appspot\.com$/ },
  { name: "Yesware", host: /(^|\.)yesware\.com$/, path: /^\/t\// },
  { name: "Yesware", host: /^t\.yesware\.com$/ },
  { name: "Mailtrack", host: /(^|\.)(mailtrack\.io|mltrk\.io)$/ },
  { name: "Boomerang", host: /(^|\.)mailstat\.us$/ },
  { name: "Bananatag", host: /(^|\.)bl-\d+\.com$/ },
  { name: "ContactMonkey", host: /(^|\.)contactmonkey\.com$/, path: /tracker/ },
  { name: "Polymail", host: /(^|\.)polymail\.io$/ },
  { name: "Mailbutler", host: /(^|\.)mailbutler\.io$/, path: /track/ },
  { name: "Cirrus Insight", host: /^tracking\.cirrusinsight\.com$/ },
  { name: "Close", host: /(^|\.)close\.(io|com)$/, path: /email_opened/ },
  { name: "Front", host: /(^|\.)frontapp\.com$/, path: /\/open\b/ },
  { name: "GitHub", host: /(^|\.)github\.com$/, path: /^\/notifications\/beacon\// },
  { name: "LinkedIn", host: /(^|\.)linkedin\.com$/, path: /^\/emimp\// },
  { name: "Facebook", host: /(^|\.)facebook\.com$/, path: /^\/email_open_log_pic\.php/ },
  { name: "X", host: /(^|\.)(twitter|x)\.com$/, path: /^\/scribe\/ibis\b/ },
  { name: "Medium", host: /(^|\.)medium\.com$/, path: /^\/_\/stat\b/ },
  { name: "Quora", host: /(^|\.)quora\.com$/, path: /^\/qemail\/mark_read\b/ },
];

function parse(url: string): URL | null {
  const u = url.trim();
  try {
    return new URL(u.startsWith("//") ? `https:${u}` : u);
  } catch {
    return null;
  }
}

/** The tracking service behind a picture's address, or null when it isn't a known tracker. */
export function knownTracker(url: string): string | null {
  const u = parse(url);
  if (!u || !/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.toLowerCase();
  const path = u.pathname + u.search;
  for (const t of KNOWN) {
    if (t.host && !t.host.test(host)) continue;
    if (t.path && !t.path.test(path)) continue;
    return t.name;
  }
  return null;
}

/** Who a blocked picture reports to: the service's name, or the address's site ("news.northwind.example"). */
export function trackerName(url: string): string {
  const known = knownTracker(url);
  if (known) return known;
  return parse(url)?.hostname.replace(/^www\./, "") || "Unknown";
}

const px = (v: string | null | undefined) => {
  if (v == null) return undefined;
  const m = /^\s*(\d+(?:\.\d+)?)\s*(px)?\s*$/i.exec(v);
  return m ? Number(m[1]) : undefined;
};

/** Whether a picture is made so nobody can see it: 1×1 or smaller (by its size, or hidden and tiny).
 *  A picture only hidden by its style isn't enough: emails hide their mobile pictures that way and show
 *  them in a narrow window, so those must keep loading. */
export function isHiddenImage(el: Element): boolean {
  const style = (el.getAttribute("style") || "").toLowerCase().replace(/\s+/g, "");
  const fromStyle = (prop: string) => px(new RegExp(`(?:^|;)${prop}:([\\d.]+(?:px)?)`).exec(style)?.[1]);
  const w = fromStyle("width") ?? px(el.getAttribute("width"));
  const h = fromStyle("height") ?? px(el.getAttribute("height"));
  if (w !== undefined && h !== undefined) return w <= 2 && h <= 2;
  const hidden = /(^|;)display:none\b/.test(style) || /(^|;)visibility:hidden\b/.test(style);
  return hidden && (w ?? h) !== undefined && (w ?? h)! <= 2;
}

// ===== links =====

// Tracking added to link addresses: removing these never changes where a link goes.
const TRACKING_PARAMS = new Set([
  "fbclid", "gclid", "gclsrc", "dclid", "gbraid", "wbraid", "msclkid", "yclid", "twclid", "ttclid", "igshid", "li_fat_id",
  "mc_cid", "mc_eid", "_hsenc", "_hsmi", "__hssc", "__hstc", "__hsfp", "hsctatracking", "mkt_tok",
  "oly_anon_id", "oly_enc_id", "vero_id", "vero_conv", "_openstat", "rb_clickid", "_kx", "ck_subscriber_id",
  "ml_subscriber", "ml_subscriber_hash", "__s", "wickedid", "s_cid", "sc_cid", "trk_contact", "trk_msg", "trk_sid",
]);
const isTrackingParam = (name: string) => {
  let n = name;
  try { n = decodeURIComponent(name.replace(/\+/g, " ")); } catch { /* keep as written */ }
  n = n.toLowerCase();
  return n.startsWith("utm_") || TRACKING_PARAMS.has(n);
};

// Redirect pages that carry the real address in the link: the click goes straight there instead.
// Never security link checkers (Microsoft Safe Links, Proofpoint, Mimecast): those protect the reader.
const REDIRECTS: { host: RegExp; path: RegExp; param: string }[] = [
  { host: /^(www\.)?google\.[a-z.]+$/, path: /^\/url$/, param: "q" },
  { host: /^(www\.)?google\.[a-z.]+$/, path: /^\/url$/, param: "url" },
  { host: /^l\.facebook\.com$/, path: /^\/l\.php$/, param: "u" },
  { host: /^l\.instagram\.com$/, path: /^\/$/, param: "u" },
  { host: /^(www\.)?youtube\.com$/, path: /^\/redirect$/, param: "q" },
  { host: /^slack-redir\.net$/, path: /^\/link$/, param: "url" },
];

function unwrap(u: URL): string | null {
  const host = u.hostname.toLowerCase();
  for (const r of REDIRECTS) {
    if (!r.host.test(host) || !r.path.test(u.pathname)) continue;
    const to = u.searchParams.get(r.param);
    if (to && /^https?:\/\//i.test(to)) return to;
  }
  // Amazon SES click tracking (also on senders' own domains): /L0/<the address, encoded>/1/…
  const ses = /^\/C?L0\/(https?(?::|%3A)[^/]+)\/\d+\//i.exec(u.pathname);
  if (ses) {
    try {
      const to = decodeURIComponent(ses[1]);
      if (/^https?:\/\/[^\s]+$/i.test(to)) return to;
    } catch { /* not encoded as expected */ }
  }
  return null;
}

/** A link without its tracking: the real address out of a tracking redirect, and tracking parameters removed.
 *  Everything else in the address stays exactly as written. Returns the link unchanged when there's nothing. */
export function cleanLink(href: string): string {
  let out = href;
  for (let i = 0; i < 3; i++) {
    const u = parse(out);
    if (!u || !/^https?:$/.test(u.protocol)) return out;
    const to = unwrap(u);
    if (!to) break;
    out = to;
  }
  // Remove parameters by hand: rebuilding the query through URLSearchParams would re-encode the rest of it.
  const hash = out.indexOf("#");
  const beforeHash = hash < 0 ? out : out.slice(0, hash);
  const fragment = hash < 0 ? "" : out.slice(hash);
  const q = beforeHash.indexOf("?");
  if (q < 0) return out;
  const pairs = beforeHash.slice(q + 1).split("&");
  const kept = pairs.filter((p) => p && !isTrackingParam(p.split("=")[0]));
  if (kept.length === pairs.filter(Boolean).length) return out;
  return beforeHash.slice(0, q) + (kept.length ? `?${kept.join("&")}` : "") + fragment;
}

// ===== blocking in an email =====

const REMOTE = /^\s*(https?:)?\/\//i;
const CSS_URL = /url\(\s*(['"]?)\s*((?:https?:)?\/\/[^'")\s]+)\s*\1\s*\)/gi;

/** Blocks the trackers in a parsed email: tracking pictures become a blank picture of the same size,
 *  tracking backgrounds are removed, and links lose their tracking. Returns who each blocked picture reported to. */
export function blockTrackers(doc: Document, opts: { links?: boolean } = {}): string[] {
  const found: string[] = [];
  const note = (url: string) => found.push(trackerName(url));
  for (const el of Array.from(doc.querySelectorAll("img, image, feImage, input[type=image]"))) {
    const tag = el.tagName.toLowerCase();
    if (tag === "img" || tag === "input") {
      const src = el.getAttribute("src") || "";
      const remote = REMOTE.test(src);
      const set = el.getAttribute("srcset") || "";
      const setUrls = set.split(",").map((c) => c.trim().split(/\s+/)[0]).filter((c) => REMOTE.test(c));
      const tracker = (remote && (knownTracker(src) || isHiddenImage(el))) ? src : setUrls.find((c) => knownTracker(c) || isHiddenImage(el));
      if (tracker) {
        note(tracker);
        el.setAttribute("src", BLANK_GIF);
        el.setAttribute("data-ember-tracker", "");
        el.removeAttribute("srcset");
      }
    } else {
      for (const a of ["href", "xlink:href"]) {
        const v = el.getAttribute(a);
        if (v && REMOTE.test(v) && knownTracker(v)) { note(v); el.removeAttribute(a); }
      }
    }
  }
  // Tracking pictures set as backgrounds (style="background:url(…)", background="…", <style> rules).
  for (const el of Array.from(doc.querySelectorAll("[background]"))) {
    const v = el.getAttribute("background") || "";
    if (REMOTE.test(v) && knownTracker(v)) { note(v); el.removeAttribute("background"); }
  }
  const scrubCss = (css: string) => css.replace(CSS_URL, (all, _q, url) => (knownTracker(url) ? (note(url), "none") : all));
  for (const el of Array.from(doc.querySelectorAll("[style]"))) {
    const v = el.getAttribute("style") || "";
    if (/url\(/i.test(v)) {
      const next = scrubCss(v);
      if (next !== v) el.setAttribute("style", next);
    }
  }
  for (const s of Array.from(doc.querySelectorAll("style"))) {
    const v = s.textContent || "";
    if (/url\(/i.test(v)) {
      const next = scrubCss(v);
      if (next !== v) s.textContent = next;
    }
  }
  if (opts.links !== false) for (const a of Array.from(doc.querySelectorAll("a[href], area[href]"))) {
    const href = a.getAttribute("href") || "";
    const clean = cleanLink(href);
    if (clean !== href) a.setAttribute("href", clean);
  }
  return found;
}

/** The trackers in an HTML fragment removed (quoted mail in a reply or forward), so they don't report
 *  the email being read again by the people it goes to. */
export function stripTrackers(html: string, opts: { links?: boolean } = {}): string {
  if (!html || !/<(img|image|feimage|input|a|area|style)\b|url\(|background=/i.test(html)) return html;
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const before = doc.body.innerHTML;
  blockTrackers(doc, opts);
  // Pictures blocked here are removed outright: a blank picture has no reason to be in a sent email.
  for (const img of Array.from(doc.body.querySelectorAll("[data-ember-tracker]"))) img.remove();
  const after = doc.body.innerHTML;
  return after === before ? html : after;
}

/** "Mailchimp", "Mailchimp and HubSpot", "Mailchimp, HubSpot and 2 others". */
export function trackerSummary(names: string[]): string {
  const unique = [...new Set(names)];
  if (unique.length <= 2) return unique.join(" and ");
  return `${unique.slice(0, 2).join(", ")} and ${unique.length - 2} other${unique.length - 2 === 1 ? "" : "s"}`;
}
