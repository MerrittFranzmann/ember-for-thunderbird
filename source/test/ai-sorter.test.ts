import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiSorter } from "../src/lib/ai-sorter";
import { aiGroup, groupKey, pruneAnswers } from "../src/lib/ai-sort";
import type { MessageHeader } from "../src/lib/types";

const inbox = (accountId: string) => ({ id: `${accountId}://Inbox`, accountId, name: "Inbox", path: "/Inbox", specialUse: ["inbox"] });
const mail = (id: number, accountId: string, mid = `m${id}@northwind.example`): MessageHeader => ({ id, date: new Date("2026-11-20T10:00:00Z"), author: "Dana <dana@fabrikam.example>", subject: "Budget", recipients: ["me@northwind.example"], ccList: [], bccList: [], headerMessageId: mid, size: 1, tags: [], flagged: false, folder: inbox(accountId) } as MessageHeader);
const answer = (group?: string) => ({ result: { answers: { kind: { choice: "people", confidence: 0.9 }, reply: 0.1, important: 0.2, receipt: 0, promotion: 0, ...(group ? { group: { choice: group, confidence: 0.9 } } : {}) } } });

function native(headers: MessageHeader[], reply: (request: any) => { status: number; body: any }) {
  const store: Record<string, any> = { aiSort: true, clefAccount: "acct", clefToken: "token-12345678", clefModel: "clef-flash", workAccounts: ["work"] };
  return {
    store,
    api: {
      storage: { local: {
        get: vi.fn(async (defaults: any) => Object.fromEntries(Object.entries(defaults).map(([k, v]) => [k, k in store ? store[k] : v]))),
        set: vi.fn(async (values: any) => { Object.assign(store, JSON.parse(JSON.stringify(values))); }),
        remove: vi.fn(async (key: string) => { delete store[key]; }),
      } },
      accounts: { list: vi.fn(async () => [{ identities: [{ email: "me@northwind.example" }] }]) },
      sparkAI: { clef: vi.fn(async (_a: string, _t: string, _m: string, request: any) => reply(request)) },
    },
    source: { headers: async () => headers, full: async () => undefined },
  };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe("AI sorting runs", () => {
  it("asks once for each inbox when one email is in a Work and a Personal account, then not again", async () => {
    const n = native([mail(1, "work", "both@x"), mail(2, "personal", "both@x")], (request) => ({ status: 200, body: answer(Object.keys(request.questions.group?.criteria || {})[0]) }));
    const sorter = new AiSorter(n.api, n.source);
    await sorter.run();
    await sorter.run(); // the second copy (deduplicated in the first run)
    const calls = n.api.sparkAI.clef.mock.calls.length;
    await sorter.run();
    expect(n.api.sparkAI.clef.mock.calls.length).toBe(calls);
    expect(aiGroup(n.store.aiGroups, mail(1, "work", "both@x"), "work")).toBeTruthy();
    expect(aiGroup(n.store.aiGroups, mail(2, "personal", "both@x"), "personal")).toBeTruthy();
  });
  it("doesn't ask again for an email whose group answer was unusable, or after Cloudflare refused groups", async () => {
    const unusable = native([mail(1, "work")], () => ({ status: 200, body: answer("no-such-group") }));
    const sorter = new AiSorter(unusable.api, unusable.source);
    await sorter.run(); await sorter.run();
    expect(unusable.api.sparkAI.clef).toHaveBeenCalledTimes(1);
    const refused = native([mail(1, "work"), mail(2, "work")], (request) => (request.questions.group ? { status: 400, body: { errors: [{ message: "bad" }] } } : { status: 200, body: answer() }));
    const plain = new AiSorter(refused.api, refused.source);
    await plain.run();
    const calls = refused.api.sparkAI.clef.mock.calls.length;
    await plain.run();
    expect(refused.api.sparkAI.clef.mock.calls.length).toBe(calls);
  });
  it("waits out Cloudflare's rate limit even when new mail arrives", async () => {
    const n = native([mail(1, "work")], () => ({ status: 429, body: {} }));
    const sorter = new AiSorter(n.api, n.source);
    await sorter.run();
    expect(n.api.sparkAI.clef).toHaveBeenCalledTimes(1);
    sorter.schedule(); // new mail
    await vi.advanceTimersByTimeAsync(6000);
    expect(n.api.sparkAI.clef).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10 * 60000);
    expect(n.api.sparkAI.clef.mock.calls.length).toBeGreaterThan(1);
  });
  it("stops after a refused token until the settings change", async () => {
    const n = native([mail(1, "work")], () => ({ status: 401, body: {} }));
    const sorter = new AiSorter(n.api, n.source);
    await sorter.run(); await sorter.run();
    expect(n.api.sparkAI.clef).toHaveBeenCalledTimes(1);
    n.store.clefToken = "token-new-87654321";
    await sorter.run();
    expect(n.api.sparkAI.clef).toHaveBeenCalledTimes(2);
  });
});

describe("pruning saved answers", () => {
  it("drops old answers for mail no longer saved, and their groups", () => {
    const now = Date.parse("2026-11-28T00:00:00Z"), minutes = (d: number) => Math.floor((now - d * 86400000) / 60000);
    const answers: any = { old: ["people", 90, minutes(200)], recent: ["people", 90, minutes(10)], kept: ["people", 90, minutes(300)] };
    const groups: any = { [groupKey({ headerMessageId: "old" }, "work")]: ["w1", "a", 90], [groupKey({ headerMessageId: "recent" }, "work")]: ["w1", "a", 90] };
    const out = pruneAnswers(answers, groups, new Set(["kept"]), now);
    expect(Object.keys(out.answers).sort()).toEqual(["kept", "recent"]);
    expect(Object.keys(out.groups)).toEqual([groupKey({ headerMessageId: "recent" }, "work")]);
  });
});
