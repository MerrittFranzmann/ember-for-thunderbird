import { describe, expect, it } from "vitest";
import { cleanLink, isHiddenImage, knownTracker, trackerName, trackerSummary } from "../src/lib/trackers";
import { linkify } from "../src/lib/body";

const img = (attrs: Record<string, string>) => ({ getAttribute: (n: string) => attrs[n] ?? null }) as unknown as Element;

describe("known trackers", () => {
  it("names the open-tracking addresses of mailing services", () => {
    expect(knownTracker("https://northwind.us1.list-manage.com/track/open.php?u=1&id=2&e=3")).toBe("Mailchimp");
    expect(knownTracker("https://u123.ct.sendgrid.net/wf/open?upn=abc")).toBe("SendGrid");
    expect(knownTracker("https://url9.news.northwind.example/wf/open?upn=abc")).toBe("SendGrid");
    expect(knownTracker("https://t.sidekickopen06.com/e1t/o/5/abc")).toBe("HubSpot");
    expect(knownTracker("https://click.e.fabrikam.example/open.aspx?ffcb10-123")).toBe("Salesforce");
    expect(knownTracker("https://r.superhuman.com/abc123.gif")).toBe("Superhuman");
    expect(knownTracker("//mailtrack.io/trace/mail/abc.png")).toBe("Mailtrack");
    expect(knownTracker("https://github.com/notifications/beacon/ABC.gif")).toBe("GitHub");
    expect(knownTracker("https://abc.r.us-east-1.awstrack.me/I0/0100/abc")).toBe("Amazon SES");
    expect(knownTracker("https://northwind.activehosted.com/lt.php?nl=1&c=2&m=3&s=4&l=open")).toBe("ActiveCampaign");
  });
  it("leaves the same services' ordinary pictures alone", () => {
    expect(knownTracker("https://mcusercontent.com/abc/images/logo.png")).toBeNull();
    expect(knownTracker("https://northwind.us1.list-manage.com/track/click?u=1")).toBeNull();
    expect(knownTracker("https://github.com/northwind.png")).toBeNull();
    expect(knownTracker("https://news.northwind.example/images/hero.jpg")).toBeNull();
    expect(knownTracker("https://northwind.activehosted.com/lt.php?nl=1&l=click")).toBeNull();
    expect(knownTracker("cid:logo@northwind")).toBeNull();
    expect(knownTracker("not a url")).toBeNull();
  });
  it("names an unknown tracker by its site", () => {
    expect(trackerName("https://www.news.northwind.example/o/abc.gif")).toBe("news.northwind.example");
    expect(trackerName("https://northwind.us1.list-manage.com/track/open.php?u=1")).toBe("Mailchimp");
  });
});

describe("hidden pictures", () => {
  it("catches 1×1, zero-sized and hidden pictures", () => {
    expect(isHiddenImage(img({ width: "1", height: "1" }))).toBe(true);
    expect(isHiddenImage(img({ width: "1px", height: "1px" }))).toBe(true);
    expect(isHiddenImage(img({ style: "width:1px;height:1px;border:0" }))).toBe(true);
    expect(isHiddenImage(img({ width: "0", height: "0" }))).toBe(true);
    expect(isHiddenImage(img({ width: "1", style: "display: none !important" }))).toBe(true);
    expect(isHiddenImage(img({ style: "display:none!important;min-height:1px!important;width:1px!important;" }))).toBe(true);
    expect(isHiddenImage(img({ alt: "", width: "1", height: "1", style: "height:1px !important;width:1px !important;border-width:0 !important" }))).toBe(true);
  });
  it("leaves pictures people can see, and spacers that hold the layout open", () => {
    expect(isHiddenImage(img({ width: "600", height: "200" }))).toBe(false);
    expect(isHiddenImage(img({}))).toBe(false);
    expect(isHiddenImage(img({ width: "1", height: "20" }))).toBe(false);
    expect(isHiddenImage(img({ width: "1" }))).toBe(false);
    expect(isHiddenImage(img({ style: "opacity:0.5" }))).toBe(false);
    // Mobile pictures hidden on the desktop and shown by the email's own narrow-window rules.
    expect(isHiddenImage(img({ style: "display:none" }))).toBe(false);
    expect(isHiddenImage(img({ width: "320", style: "display:none;max-height:0;overflow:hidden" }))).toBe(false);
    expect(isHiddenImage(img({ style: "max-height:0;overflow:hidden" }))).toBe(false);
    expect(isHiddenImage(img({ width: "100%" }))).toBe(false);
  });
});

describe("clean links", () => {
  it("removes tracking parameters and keeps everything else exactly as written", () => {
    expect(cleanLink("https://shop.northwind.example/p/42?utm_source=news&utm_medium=email&color=red")).toBe("https://shop.northwind.example/p/42?color=red");
    expect(cleanLink("https://shop.northwind.example/p?q=a%20b&fbclid=xyz&x=~y#reviews")).toBe("https://shop.northwind.example/p?q=a%20b&x=~y#reviews");
    expect(cleanLink("https://shop.northwind.example/p?utm_campaign=fall#top")).toBe("https://shop.northwind.example/p#top");
    expect(cleanLink("https://blog.fabrikam.example/post?_hsenc=abc&_hsmi=1&mc_eid=2&page=3")).toBe("https://blog.fabrikam.example/post?page=3");
    expect(cleanLink("https://shop.northwind.example/p?UTM_Source=x&id=1")).toBe("https://shop.northwind.example/p?id=1");
  });
  it("returns a link with nothing to remove unchanged", () => {
    for (const href of ["https://northwind.example/a?b=c&d=e", "https://northwind.example/", "mailto:ada@northwind.example?subject=utm_source", "#top", "not a link"]) {
      expect(cleanLink(href)).toBe(href);
    }
  });
  it("goes straight to the address inside a tracking redirect", () => {
    expect(cleanLink("https://www.google.com/url?q=https://northwind.example/doc&sa=D&usg=abc")).toBe("https://northwind.example/doc");
    expect(cleanLink("https://l.facebook.com/l.php?u=https%3A%2F%2Fnorthwind.example%2Fevent%3Futm_source%3Dfb&h=x")).toBe("https://northwind.example/event");
    expect(cleanLink("https://abc.r.us-east-1.awstrack.me/L0/https:%2F%2Fnorthwind.example%2Forders%2F7/1/0100-abc/xyz=123")).toBe("https://northwind.example/orders/7");
    expect(cleanLink("https://links.northwind.example/CL0/https:%2F%2Fnorthwind.example%2Fhelp/1/abc/def")).toBe("https://northwind.example/help");
  });
  it("never unwraps link-safety checkers", () => {
    const safe = "https://nam12.safelinks.protection.outlook.com/?url=https%3A%2F%2Fnorthwind.example%2F&data=abc";
    expect(cleanLink(safe)).toBe(safe);
    const proofpoint = "https://urldefense.com/v3/__https://northwind.example/__;!!abc$";
    expect(cleanLink(proofpoint)).toBe(proofpoint);
  });
  it("cleans links in plain-text emails only when asked", () => {
    const text = "See https://northwind.example/sale?utm_source=mail&id=4 today";
    expect(linkify(text, { cleanLinks: true })).toContain('href="https://northwind.example/sale?id=4"');
    expect(linkify(text, { cleanLinks: true })).toContain(">https://northwind.example/sale?utm_source=mail&amp;id=4</a>");
    expect(linkify(text)).toContain('href="https://northwind.example/sale?utm_source=mail&amp;id=4"');
  });
});

describe("summary", () => {
  it("names up to two services", () => {
    expect(trackerSummary(["Mailchimp"])).toBe("Mailchimp");
    expect(trackerSummary(["Mailchimp", "Mailchimp", "HubSpot"])).toBe("Mailchimp and HubSpot");
    expect(trackerSummary(["Mailchimp", "HubSpot", "news.northwind.example"])).toBe("Mailchimp, HubSpot and 1 other");
    expect(trackerSummary(["A", "B", "C", "D"])).toBe("A, B and 2 others");
  });
});
