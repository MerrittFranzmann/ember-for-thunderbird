import { describe, expect, it } from "vitest";
import { extractBodies, splitQuotedText, textToHtml, usesCid } from "../src/lib/body";

describe("conversation rendering", () => {
  it("separates trailing quoted history", () => {
    expect(splitQuotedText("New reply\n\nOn Monday, Ada wrote:\n> History")).toEqual({ text: "New reply", quote: "On Monday, Ada wrote:\n> History" });
    expect(splitQuotedText("New reply\n\n> Old text").quote).toBe("> Old text");
  });
  it("preserves inline replies and quote-only messages", () => {
    for (const text of ["> Question\nAnswer", "Opening\n> Question\nAnswer", "> Only quoted text"]) expect(splitQuotedText(text)).toEqual({ text, quote: "" });
  });
  it("never treats an attached email or a text attachment as the message body", () => {
    expect(extractBodies({ parts: [{ contentType: "text/plain", name: "secret.txt", body: "Secret", headers: { "content-disposition": ["attachment"] } }, { contentType: "text/plain", name: "more-notes.txt", body: "Not the message body" }, { contentType: "message/rfc822", parts: [{ contentType: "text/html", body: "Forwarded" }] }, { contentType: "text/plain", body: "Actual message" }] })).toEqual({ text: "Actual message" });
  });
  it("escapes email text and makes safe links", () => {
    const html = textToHtml('<script>alert(1)</script>\nhttps://example.org/path\n> quote');
    expect(html).not.toContain("<script>");
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain("<blockquote>");
  });
});

describe("plain-text links", () => {
  it("links the address inside <…> and quotes, not the escaped bracket", () => {
    const html = textToHtml(`See <https://example.com/x?a=1&b=2> or "https://example.com/y".`);
    expect(html).toContain(`href="https://example.com/x?a=1&amp;b=2"`);
    expect(html).toContain(`&lt;<a`); expect(html).toContain(`</a>&gt;`);
    expect(html).toContain(`href="https://example.com/y"`);
    expect(html).not.toContain("&amp;gt");
  });
});

describe("Apple Mail text around a file", () => {
  it("keeps the text after an inline file (text, file, text)", () => {
    const part = (contentType: string, body?: string, name?: string) => ({ contentType, body, name, headers: {} } as any);
    const b = extractBodies({ contentType: "multipart/alternative", parts: [part("text/plain", "Before\nAfter"), { contentType: "multipart/mixed", parts: [part("text/html", "<html><body><p>Before</p></body></html>"), part("application/pdf", undefined, "plan.pdf"), part("text/html", "<html><body style='x'><p>After</p></body></html>")] }] } as any);
    expect(b.html).toContain("Before"); expect(b.html).toContain("<p>After</p>");
    expect(b.text).toBe("Before\nAfter");
  });
});

describe("inline parts", () => {
  it("counts only a real cid: reference, not the id appearing in the text", () => {
    expect(usesCid('<img src="cid:logo@x">', "<logo@x>")).toBe(true);
    expect(usesCid("<td style=\"background:url(cid:LOGO@X)\">", "<logo@x>")).toBe(true);
    expect(usesCid("<p>See report.pdf, attached.</p>", "<report.pdf>")).toBe(false);
    expect(usesCid('<img src="cid:10">', "<1>")).toBe(false);
    expect(usesCid('<img src="cid:1">', "<1>")).toBe(true);
    expect(usesCid("<p>hi</p>", undefined)).toBe(false);
  });
});
