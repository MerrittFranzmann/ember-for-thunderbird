import { htmlToText, type Bodies } from "./body";

/** Only email history markers, never an arbitrary editorial blockquote. */
// (#OLK_SRC_BODY_SECTION: Outlook for Mac's quoted email; #mail-editor-reference-message-container: the new Outlook's.)
export const HISTORY_SELECTOR = '.gmail_quote, .yahoo_quoted, blockquote[type="cite"], .moz-cite-prefix, #divRplyFwdMsg, #OLK_SRC_BODY_SECTION, #mail-editor-reference-message-container';

export function splitHtmlHistory(html: string): { current: string; history: string } {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const nodes = Array.from(doc.querySelectorAll(HISTORY_SELECTOR)).filter((node) => !node.parentElement?.closest(HISTORY_SELECTOR));
  if (answersInline(doc, nodes)) return { current: html, history: "" };
  const history = doc.createElement("div");
  for (const node of nodes) {
    if (!doc.contains(node)) continue;
    history.append(node.cloneNode(true));
    if (node.id === "divRplyFwdMsg") {
      while (node.nextSibling) { history.append(node.nextSibling.cloneNode(true)); node.nextSibling.remove(); }
    }
    node.remove();
  }
  if (!history.childNodes.length) return { current: html, history: "" };
  // Quote-only messages must never turn into an empty card.
  const visible = doc.body.cloneNode(true) as HTMLElement;
  visible.querySelectorAll("script,style,noscript,title").forEach((node) => node.remove());
  if (!visible.textContent?.trim() && !visible.querySelector("img")) return { current: html, history: "" };
  return { current: doc.documentElement.outerHTML, history: history.innerHTML };
}

/** Point-by-point answers (quote, answer, quote, answer): the reply's own words sit between two quotes, and
 *  taking the quotes out would leave answers without their questions. Such an email stays whole. */
function answersInline(doc: Document, nodes: Element[]): boolean {
  if (nodes.length < 2) return false;
  const quotes = new Set(nodes);
  // Outlook's history is its #divRplyFwdMsg header and everything after it.
  const outlook = nodes.find((node) => node.id === "divRplyFwdMsg");
  const owner = (text: Node) => {
    if (outlook && outlook.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING) return outlook;
    for (let el = text.parentElement; el; el = el.parentElement) if (quotes.has(el)) return el;
    return null;
  };
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  let current: Element | null = null, answered = false;
  for (let text = walker.nextNode(); text; text = walker.nextNode()) {
    if (!(text.textContent || "").trim()) continue;
    const quote = owner(text);
    if (quote) {
      if (current && answered && quote !== current) return true;
      current = quote; answered = false;
    } else if (current) answered = true;
  }
  return false;
}

export function normalizeQuoteText(text: string): string {
  return text.normalize("NFKC").replace(/^\s*>+\s?/gm, "").replace(/[\u200b-\u200f\ufeff]/g, "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim().toLowerCase();
}

/** Require a substantial exact text passage; a shared greeting/signature is not a match. */
export function quotedOriginalIds(history: Bodies, originals: { id: number; body: Bodies }[]): number[] {
  const quote = normalizeQuoteText(history.text || (history.html ? htmlToText(history.html) : ""));
  if (!quote) return [];
  return originals.filter(({ body }) => {
    const text = normalizeQuoteText(body.text || (body.html ? htmlToText(body.html) : ""));
    return text.length >= 32 && text.split(/\s+/).length >= 6 && quote.includes(text);
  }).map(({ id }) => id);
}

export interface QuotedHistoryRequest {
  message: import("./types").MessageHeader;
  history: Bodies;
  cid: Map<string, string>;
  forcePanel?: boolean;
}
