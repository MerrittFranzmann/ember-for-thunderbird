// Message body helpers: pick the best part, build snippets, and prepare HTML for a
// locked-down iframe (sandbox without scripts, strict CSP, remote content
// blocked unless the user opts in).

import type { MessagePart } from "./types";
import { splitHtmlHistory } from "./quoted-history";
import { escapeHtml } from "./format";
import { perf } from "./perf-recorder";
import { darkStyleOf, type DarkStyle } from "./email-dark";
import { standardizeText, STANDARD_TEXT_CSS } from "./email-text";
import { blockTrackers, cleanLink } from "./trackers";

export interface Bodies {
  html?: string;
  text?: string;
}

/** Walk the MIME tree and collect the first text/html and text/plain bodies (non-attachment). */
export function extractBodies(root: MessagePart | undefined): Bodies {
  const out: Bodies = {};
  const walk = (p: MessagePart | undefined) => {
    if (!p) return;
    const ct = (p.contentType || "").toLowerCase();
    const disp = (p.headers?.["content-disposition"]?.[0] || "").toLowerCase();
    const isAttachment = disp.startsWith("attachment") || !!p.name;
    if (ct === "message/rfc822" && p !== root) return; // forwarded message attachment
    // Apple Mail puts a file in the middle of the text as text, file, text (multipart/mixed): all the text, not the first piece.
    if (ct.startsWith("multipart/mixed")) {
      const pieces = (kind: string) => (p.parts || []).filter((c) => (c.contentType || "").toLowerCase().startsWith(kind) && typeof c.body === "string" && !c.name && !(c.headers?.["content-disposition"]?.[0] || "").toLowerCase().startsWith("attachment"));
      const html = pieces("text/html"), text = pieces("text/plain");
      if (html.length > 1 && out.html === undefined) out.html = html[0].body + html.slice(1).map((c) => /<body[^>]*>([\s\S]*)<\/body>/i.exec(c.body!)?.[1] ?? c.body).join("");
      if (text.length > 1 && out.text === undefined) out.text = text.map((c) => c.body).join("\n");
    }
    if (!isAttachment && typeof p.body === "string") {
      if (ct.startsWith("text/html") && out.html === undefined) out.html = p.body;
      else if (ct.startsWith("text/plain") && out.text === undefined) out.text = p.body;
    }
    p.parts?.forEach(walk);
  };
  walk(root);
  return out;
}

export function htmlToText(html: string): string {
  try {
    // Template contents are inert: indexing must never activate remote resources.
    const template = document.createElement("template");
    template.innerHTML = html;
    const content = template.content;
    content.querySelectorAll("style,script,head,title,noscript,iframe,object,link,img,video,audio,source").forEach((e) => e.remove());
    content.querySelectorAll("br").forEach((e) => e.replaceWith("\n"));
    content.querySelectorAll("p,div,tr,li,h1,h2,h3,h4,blockquote").forEach((e) => e.append("\n"));
    return content.textContent || "";
  } catch {
    return html.replace(/<[^>]+>/g, " ");
  }
}

/** A one/two line preview: no quoted text, no signatures, collapsed whitespace. */
export function makeSnippet(b: Bodies, max = 220): string {
  let text = b.text ?? (b.html ? htmlToText(b.html) : "");
  const lines: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (/^>/.test(line)) continue;
    if (/^(on .{4,120} wrote:|am .{4,120} schrieb .*:|-----original message-----)$/i.test(line)) break;
    if (line === "--" || line === "-- ") break;
    if (/^(view (it |this )?(online|in (your )?browser)|read (it )?online|unsubscribe|having trouble viewing)/i.test(line)) continue;
    if (/^https?:\/\/\S+$/.test(line)) continue;
    if (line) lines.push(line);
    if (lines.join(" ").length > max) break;
  }
  const s = lines.join(" ").replace(/\s+/g, " ").replace(/‌|­|͏/g, "").trim();
  return s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s;
}

const URL_RE = /\b((?:https?:\/\/|mailto:|www\.)[^\s<>"']+[^\s<>"'.,;:!?)\]])/gi;

/** Plain text → safe HTML with clickable links and dimmed quote blocks. */
export function textToHtml(text: string, opts: { cleanLinks?: boolean } = {}): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let quoteDepth = 0;
  for (const line of lines) {
    const m = line.match(/^((?:>\s?)+)/);
    const depth = m ? (m[1].match(/>/g) || []).length : 0;
    while (quoteDepth < depth) {
      out.push("<blockquote>");
      quoteDepth++;
    }
    while (quoteDepth > depth) {
      out.push("</blockquote>");
      quoteDepth--;
    }
    const content = m ? line.slice(m[1].length) : line;
    out.push(linkify(content, opts) + "\n");
  }
  while (quoteDepth-- > 0) out.push("</blockquote>");
  return out.join("");
}

/** Plain text → escaped HTML with its links clickable. Links are found in the raw text (found after
 *  escaping, "<https://x/a>" linked to "https://x/a&gt" ). */
export function linkify(raw: string, opts: { cleanLinks?: boolean } = {}): string {
  let out = "", last = 0;
  for (const m of raw.matchAll(URL_RE)) {
    const u = m[0], at = m.index ?? 0;
    const plain = u.startsWith("www.") ? "https://" + u : u;
    const href = opts.cleanLinks ? cleanLink(plain) : plain;
    out += escapeHtml(raw.slice(last, at)) + `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(u)}</a>`;
    last = at + u.length;
  }
  return out + escapeHtml(raw.slice(last));
}

export interface PreparedHtml {
  srcdoc: string;
  hasRemote: boolean;
  /** How the email should look in dark mode (see email-dark.ts). */
  darkStyle?: DarkStyle;
  hasQuotes?: boolean;
  /** No text and nothing to see (Outlook's meeting responses often have an empty HTML body). */
  empty?: boolean;
  /** Who each blocked tracking picture reported to (one entry per picture; empty when none or not blocking). */
  trackers?: string[];
}

const REMOTE_RE = /^(https?:)?\/\//i;
/** A remote picture in CSS: url(…), or image-set("…") written without url(. */
const REMOTE_CSS = /(?:url|image-set)\(\s*['"]?\s*(https?:)?\/\//i;

/**
 * Sanitize email HTML for the reader iframe.
 * - removes scripts, event handlers, <base>, meta refresh, forms' actions, iframes/objects
 * - rewrites cid: references to data: URLs (inline images), or marks unresolved ones for HtmlFrame
 * - detects remote resources (img/srcset/background/CSS url()) so the UI can offer "Load images"
 * - wraps in a document with a strict CSP; remote images allowed only when `allowRemote`.
 */
export function prepareHtml(
  html: string,
  opts: { allowRemote: boolean; blockTrackers?: boolean; cid?: Map<string, string>; dark?: boolean; extraCss?: string; hideQuotes?: boolean; standardizeText?: boolean },
): PreparedHtml {
  const done = perf.span("spark.prepare-html", { kb: Math.round(html.length / 1024) });
  // Splitting history is a second full parse; only pay for it when quotes are hidden.
  const separated = opts.hideQuotes ? splitHtmlHistory(html) : undefined;
  const doc = new DOMParser().parseFromString(separated ? separated.current : html, "text/html");
  let hasRemote = false;
  const darkStyle = darkStyleOf(doc);

  doc.querySelectorAll("script,base,iframe,frame,frameset,object,embed,applet,link[rel=import],meta[http-equiv]").forEach((e) => {
    // Keep charset metas; drop refresh / CSP / anything else.
    e.remove();
  });
  doc.querySelectorAll("link").forEach((l) => {
    const href = l.getAttribute("href") || "";
    if (REMOTE_RE.test(href)) hasRemote = true;
    l.remove(); // external stylesheets are remote content; never load them
  });
  // Before remote pictures are counted: an email whose only remote pictures are trackers has nothing to load.
  const trackers = opts.blockTrackers ? blockTrackers(doc) : [];

  const all = doc.querySelectorAll("*");
  for (const el of Array.from(all)) {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const val = attr.value;
      if (name.startsWith("on")) el.removeAttribute(attr.name);
      else if ((name === "href" || name === "xlink:href") && /^\s*(javascript|data|vbscript):/i.test(val))
        el.removeAttribute(attr.name);
      else if (name === "action" || name === "formaction") el.removeAttribute(attr.name);
    }
    const tag = el.tagName.toLowerCase();
    if (tag === "a" || tag === "area") {
      // A link with no scheme would resolve against Ember's own page (the email's base): "//host" is
      // https, a relative path ("page.html") goes nowhere. "#part" stays (HtmlFrame scrolls to it).
      const href = (el.getAttribute("href") || "").trim();
      if (href.startsWith("//")) el.setAttribute("href", `https:${href}`);
      else if (/^www\./i.test(href)) el.setAttribute("href", `https://${href}`);
      else if (href && !href.startsWith("#") && !/^[a-z][a-z0-9+.-]*:/i.test(href)) el.removeAttribute("href");
      el.setAttribute("target", "_blank");
      el.setAttribute("rel", "noopener noreferrer");
    }
    for (const a of ["src", "background", "poster", "srcset"]) {
      const v = el.getAttribute(a);
      if (!v) continue;
      if (/^\s*cid:/i.test(v)) {
        const id = v.trim().slice(4).replace(/^<|>$/g, "");
        let decoded = id;
        try { decoded = decodeURIComponent(id); } catch { /* malformed received ID */ }
        const data = opts.cid?.get(id) || opts.cid?.get(decoded);
        if (data) el.setAttribute(a, data);
        else {
          // HtmlFrame fills these in on the live document once the part arrives.
          el.removeAttribute(a);
          if (a !== "srcset") el.setAttribute(`data-cid-${a}`, id);
        }
      } else if (REMOTE_RE.test(v.trim()) || (a === "srcset" && /(^|[\s,])(https?:)?\/\//i.test(v))) {
        hasRemote = true;
      }
    }
    // SVG pictures (<image href>, <feImage>) are remote images too: the "Load images" bar must offer them.
    if ((tag === "image" || tag === "feimage") && [el.getAttribute("href"), el.getAttribute("xlink:href")].some((v) => !!v && /^\s*(https?:)?\/\//i.test(v))) hasRemote = true;
    const style = el.getAttribute("style");
    if (style && REMOTE_CSS.test(style)) hasRemote = true;
  }
  doc.querySelectorAll("style").forEach((s) => {
    if (REMOTE_CSS.test(s.textContent || "") || /@import/i.test(s.textContent || ""))
      hasRemote = true;
  });

  const imgSrc = opts.allowRemote ? "data: https: http:" : "data:";
  const csp =
    `default-src 'none'; img-src ${imgSrc}; style-src 'unsafe-inline'` +
    (opts.allowRemote ? " https: http:" : "") +
    `; font-src data:${opts.allowRemote ? " https:" : ""}; media-src 'none'; form-action 'none'`;

  const headExtra =
    `<meta http-equiv="Content-Security-Policy" content="${csp}">` +
    // Light stays light; in dark mode the frame's colour scheme lets the email's own dark rules apply.
    `<meta name="color-scheme" content="light dark">` +
    // Pictures and links never tell the sender's servers where they were opened from.
    `<meta name="referrer" content="no-referrer">` +
    `<base target="_blank">` +
    `<style>${BASE_EMAIL_CSS}${opts.extraCss || ""}</style>`;

  // Spark-style standard text: marked after sanitizing, enforced after the email's own styles.
  const standard = opts.standardizeText ? (standardizeText(doc), `<style>${STANDARD_TEXT_CSS}</style>`) : "";
  const head = (doc.head ? doc.head.innerHTML : "") + standard;
  const bodyAttrs = doc.body
    ? Array.from(doc.body.attributes)
        .map((a) => `${a.name}="${escapeHtml(a.value)}"`)
        .join(" ")
    : "";
  const body = doc.body ? doc.body.innerHTML : "";
  const empty = !doc.body || (!doc.body.textContent?.trim() && !doc.body.querySelector("img,svg,video,picture,canvas,hr,input,button"));
  const srcdoc = `<!doctype html><html><head><meta charset="utf-8">${headExtra}${head}</head><body ${bodyAttrs}>${body}</body></html>`;
  done();
  return {
    srcdoc, hasRemote, darkStyle, empty, trackers,
    get hasQuotes() { return !!(separated || splitHtmlHistory(html)).history; },
  };
}

// Ember's base email typography. It comes before the email's own styles, so it only fills in
// what the sender left unset (plain-looking mail gets Ember's look; designed mail keeps its own).
const BASE_EMAIL_CSS = `
html{background:#fff;color:#000;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;}
body{margin:0;padding:2px 0 6px;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Helvetica Neue",Helvetica,Arial,sans-serif;font-size:14px;line-height:1.57;color:#000;vertical-align:baseline;overflow-wrap:break-word;word-wrap:break-word;}
h1{font-size:24px;font-weight:600;}h2{font-size:16px;font-weight:600;}h3,h4,h5,h6{font-size:14px;font-weight:600;}
b,strong{font-weight:600;}
a{color:#007cff;text-decoration:underline;}a:hover{color:#0053cf;}
img{max-width:100%;height:auto;}
table{max-width:100%;}
pre{white-space:pre-wrap;}
blockquote[type=cite]{margin:8px 0;padding:8px 15px;border:1px solid rgba(0,8,30,.08);border-radius:5px;font-style:italic;line-height:22px;}
`;

/** Plain-text email rendered in the same frame pipeline (keeps one code path for reader layout). */
export function prepareText(text: string, dark: boolean): PreparedHtml {
  const fg = dark ? "#e8e8ed" : "#1d1d1f";
  const bg = dark ? "#1c1c1e" : "#ffffff";
  const quote = dark ? "#9a9aa2" : "#5b6270";
  const link = dark ? "#5aa9ff" : "#0a66d8";
  const css = `html{background:${bg};color:${fg};}body{margin:0;padding:4px 2px 8px;font:15px/1.55 -apple-system,BlinkMacSystemFont,"SF Pro Text","Helvetica Neue",sans-serif;white-space:pre-wrap;overflow-wrap:anywhere;}a{color:${link};}blockquote{margin:6px 0;padding-left:12px;border-left:3px solid ${quote};color:${quote};white-space:pre-wrap;}`;
  const csp = `default-src 'none'; style-src 'unsafe-inline'; img-src data:`;
  return {
    hasRemote: false,
    srcdoc: `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="color-scheme" content="${dark ? "dark" : "light"}"><base target="_blank"><style>${css}</style></head><body>${textToHtml(text.replace(/\s+$/, ""))}</body></html>`,
  };
}

/** Strip an email HTML document down to its <body> content for quoting in replies. */
export function bodyInner(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script,style,base,meta,link,iframe,object,embed,title").forEach((e) => e.remove());
  doc.querySelectorAll("*").forEach((el) => {
    for (const a of Array.from(el.attributes)) if (a.name.toLowerCase().startsWith("on")) el.removeAttribute(a.name);
  });
  return doc.body?.innerHTML || "";
}

const HELD = ["src", "srcset", "background", "style"] as const;
const REMOTE_URL_RE = /url\(\s*['"]?\s*(https?:)?\/\//i;

/** Quoted mail in a reopened draft goes into the composer's live page, which has no image CSP: its remote
 *  images (tracking pixels) are parked as data-ember-* while editing. Parsed inertly, so nothing loads. */
export function holdQuotedRemote(html: string): { html: string; held: number } {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  let held = 0;
  for (const el of Array.from(doc.body.querySelectorAll("blockquote *, .moz-forward-container *, blockquote, .moz-forward-container"))) {
    for (const a of HELD) {
      const v = el.getAttribute(a);
      if (!v) continue;
      const remote = a === "style" ? REMOTE_URL_RE.test(v) : a === "srcset" ? /https?:/i.test(v) : REMOTE_RE.test(v.trim());
      if (!remote) continue;
      el.setAttribute(`data-ember-${a}`, v);
      el.removeAttribute(a);
      held++;
    }
  }
  return held ? { html: doc.body.innerHTML, held } : { html, held: 0 };
}

/** Puts parked images back (for sending, saving, or "Show images"). */
export function releaseQuotedRemote(html: string): string {
  if (!html.includes("data-ember-")) return html;
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  for (const a of HELD) {
    for (const el of Array.from(doc.body.querySelectorAll(`[data-ember-${a}]`))) {
      el.setAttribute(a, el.getAttribute(`data-ember-${a}`) || "");
      el.removeAttribute(`data-ember-${a}`);
    }
  }
  return doc.body.innerHTML;
}

/** Separate a trailing reply history while preserving inline responses. */
export function splitQuotedText(text: string): { text: string; quote: string } {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const marker = lines.findIndex((line) => /^(?:On .+wrote:|Am .+schrieb.*:|[-_]{3,}\s*(?:Original Message|Forwarded message)\s*[-_]*|Begin forwarded message:)\s*$/i.test(line.trim()));
  let start = marker;
  if (start < 0) {
    start = lines.findIndex((line) => /^\s*>/.test(line));
    // Non-quoted text after a quote is an inline reply: preserve the whole message.
    if (start >= 0 && lines.slice(start).some((line) => line.trim() && !/^\s*>/.test(line))) start = -1;
  }
  if (start <= 0 || !lines.slice(0, start).join("").trim()) return { text, quote: "" };
  return { text: lines.slice(0, start).join("\n").trimEnd(), quote: lines.slice(start).join("\n") };
}

export function splitMessageHistory(body: Bodies): { current: Bodies; history: Bodies; hasHistory: boolean } {
  const plain = body.text !== undefined ? splitQuotedText(body.text) : undefined;
  const rich = body.html ? perf.measure("spark.split-history", () => splitHtmlHistory(body.html!), { kb: Math.round(body.html.length / 1024) }) : undefined;
  return {
    current: { ...(plain ? { text: plain.text } : {}), ...(rich ? { html: rich.current } : {}) },
    history: { ...(plain?.quote ? { text: plain.quote } : {}), ...(rich?.history ? { html: rich.history } : {}) },
    hasHistory: !!(rich ? rich.history : plain?.quote),
  };
}

/** Whether an email's HTML shows a part inline (a `cid:` reference to its Content-ID). Only a real reference
 *  counts: a short Content-ID like "<1>" or "<report.pdf>" can appear in the text of an email that doesn't
 *  show it, and that file must stay in the list. */
export function usesCid(html: string, contentId: string | undefined): boolean {
  const id = String(contentId || "").trim().replace(/^<|>$/g, "");
  if (!id || !html) return false;
  const forms = [id, encodeURIComponent(id)].map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`cid:(?:${forms.join("|")})(?=["'\\s>)]|$)`, "i").test(html);
}

