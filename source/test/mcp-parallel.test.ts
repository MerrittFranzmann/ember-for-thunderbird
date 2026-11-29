// @ts-nocheck -- runs the MCP server as a Node child process (no Node type definitions in the project).
import { afterAll, beforeAll, expect, it } from "vitest";
import { spawn } from "node:child_process";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

// Two tool calls sent at once, before any connection exists, with large answers: they must share one socket.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spark-mcp-par-"));
const socketPath = path.join(dir, "agent.sock");
let connections = 0;
let spark, child;
const answers = new Map();
let lineBuffer = "";
const call = (id, method, params = {}) => new Promise((resolve) => { answers.set(id, resolve); child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); });
beforeAll(async () => {
  spark = net.createServer((conn) => {
    connections++;
    let buf = "";
    conn.on("data", (chunk) => {
      buf += chunk;
      let end;
      while ((end = buf.indexOf("\n")) >= 0) {
        const request = JSON.parse(buf.slice(0, end)); buf = buf.slice(end + 1);
        const big = "x".repeat(300_000); // arrives in many chunks
        const text = JSON.stringify({ id: request.id, result: { id: request.params.id, body: big } }) + "\n";
        conn.write(text); // whole lines per connection, as Ember writes them (they arrive in many chunks)
      }
    });
  });
  await new Promise((resolve) => spark.listen(socketPath, resolve));
  child = spawn(process.execPath, [path.resolve("mcp/spark-mcp.mjs")], { env: { ...process.env, SPARK_AGENT_SOCKET: socketPath } });
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    lineBuffer += chunk;
    let end;
    while ((end = lineBuffer.indexOf("\n")) >= 0) { const message = JSON.parse(lineBuffer.slice(0, end)); lineBuffer = lineBuffer.slice(end + 1); answers.get(message.id)?.(message); }
  });
  await call(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
});
afterAll(() => { child?.kill(); spark?.close(); fs.rmSync(dir, { recursive: true, force: true }); });

it("answers parallel first calls over one connection", async () => {
  const [a, b] = await Promise.all([
    call(2, "tools/call", { name: "read_email", arguments: { id: "a@x" } }),
    call(3, "tools/call", { name: "read_email", arguments: { id: "b@x" } }),
  ]);
  expect(a.result.isError).toBeFalsy();
  expect(b.result.isError).toBeFalsy();
  expect(a.result.content[0].text).toContain("a@x");
  expect(b.result.content[0].text).toContain("b@x");
  expect(connections).toBe(1);
}, 20000);
