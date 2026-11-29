// Save the open conversation as PDF (Reader's button): load each email, lay the conversation out
// (thread-pdf.ts), print it with the sparkPrint Experiment, offer the Save dialog.
import { api } from "./api";
import { store } from "./store.svelte";
import { loadMessage } from "./message-data";
import { extractBodies, prepareHtml, splitMessageHistory, usesCid } from "./body";
import { quotedOriginalIds } from "./quoted-history";
import { inlineImage } from "./inline-images";
import { isFileAttachment } from "./attachments";
import { saveFile } from "./attachment-actions";
import { buildThreadHtml, pdfName, type PrintBody, type PrintMessage } from "./thread-pdf";
import type { MessageHeader } from "./types";

const cidOf = (id: string) => id.replace(/^<|>$/g, "");

/** The sanitized email document's styles, body content and body colours, for its shadow root. */
function printBody(srcdoc: string): PrintBody {
  const doc = new DOMParser().parseFromString(srcdoc, "text/html");
  const styles = Array.from(doc.querySelectorAll("style"), (s) => s.textContent || "").join("\n");
  doc.querySelectorAll("style").forEach((s) => s.remove());
  const body = doc.body;
  const bodyStyle = [body.getAttribute("style") || "", body.getAttribute("bgcolor") ? `background-color:${body.getAttribute("bgcolor")}` : "", body.getAttribute("text") ? `color:${body.getAttribute("text")}` : ""].filter(Boolean).join(";");
  return { styles, html: body.innerHTML, bodyStyle, standardBody: body.hasAttribute("data-spark-text-body") };
}

type Loaded = Awaited<ReturnType<typeof loadMessage>>;

/** One email's page. `keepHistory`: its quoted part is shown (what it quotes isn't elsewhere in the PDF). */
async function printMessage(h: MessageHeader, loaded: Loaded, allowRemote: boolean, keepHistory: boolean): Promise<PrintMessage> {
  const bodies = extractBodies(loaded.full);
  const current = keepHistory ? bodies : splitMessageHistory(bodies).current;
  const html = current.html || bodies.html;
  let body: PrintMessage["body"];
  if (html) {
    const cid = new Map<string, string>();
    for (const a of loaded.atts) {
      if (!a.contentId || !usesCid(html, a.contentId)) continue;
      try { cid.set(cidOf(a.contentId), await inlineImage(api, h, a)); } catch { /* the image is left out */ }
    }
    body = { html: printBody(prepareHtml(html, { allowRemote, blockTrackers: store.settings.blockTrackers, cid, standardizeText: store.settings.standardizeEmailText }).srcdoc) };
  } else body = { text: current.text ?? bodies.text ?? "" };
  const attachments = loaded.atts.filter((a) => isFileAttachment(a) && !(html && usesCid(html, a.contentId))).map((a) => ({ name: a.name || "attachment", size: a.size || 0 }));
  return { from: h.author, to: h.recipients || [], cc: h.ccList || [], date: h.date, attachments, body };
}

/** An email that couldn't be loaded: the rest of the conversation still prints. */
const missing = (h: MessageHeader): PrintMessage => ({ from: h.author, to: h.recipients || [], cc: h.ccList || [], date: h.date, attachments: [], body: { text: "This email couldn't be loaded. Open it in Ember to read it." } });

/** US Letter where it's the norm, else A4. */
const paper = () => (/^(en|es|fr)-(US|CA|MX|PH)$/i.test(navigator.language) ? "letter" : "a4");

/** Save these emails (oldest first) as one PDF; the Save dialog picks where. */
export async function saveConversationPdf(subject: string, headers: MessageHeader[]) {
  const allowRemote = store.settings.loadRemoteImages;
  // Up to 6 emails load at once (one at a time took ~5 s for a 60-email thread); order is kept.
  const loaded: (Loaded | null)[] = [];
  let next = 0;
  const load = async () => { while (next < headers.length) { const i = next++; loaded[i] = await loadMessage(api, headers[i].id).catch(() => null); } };
  await Promise.all(Array.from({ length: Math.min(6, headers.length) }, load));
  // A quoted part is left out when what it quotes is another email in the PDF (as the reader does); a
  // forward's or a first-time Cc's history quotes mail that isn't, so it stays.
  const currents = loaded.map((l, i) => (l ? { id: i, body: splitMessageHistory(extractBodies(l.full)).current } : null)).filter((x): x is { id: number; body: ReturnType<typeof splitMessageHistory>["current"] } => !!x);
  const messages: PrintMessage[] = [];
  next = 0;
  const lay = async () => {
    while (next < headers.length) {
      const i = next++, l = loaded[i];
      if (!l) { messages[i] = missing(headers[i]); continue; }
      const split = splitMessageHistory(extractBodies(l.full));
      const keepHistory = split.hasHistory && !quotedOriginalIds(split.history, currents.filter((c) => c.id !== i)).length;
      messages[i] = await printMessage(headers[i], l, allowRemote, keepHistory).catch(() => missing(headers[i]));
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, headers.length) }, lay));
  // The Experiment loads the document in a hidden browser without scripts and prints it.
  const bytes: Uint8Array<ArrayBuffer> = await api.sparkPrint.htmlToPDF(buildThreadHtml(subject, messages, allowRemote), { paper: paper() });
  await saveFile(new Blob([bytes], { type: "application/pdf" }), pdfName(subject));
}
