import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { transformSourceToJapanese } from "./ja-plugin";

const dict = JSON.parse(readFileSync(path.resolve(import.meta.dirname, "ja.json"), "utf8"));

describe("japaneseUi AST transform", () => {
  it("translates JSX text, label attributes, component names, and preserves non-label code", () => {
    const input = `
      export const HANGS_EXPLAINED = "Hangs let people in a room talk to each other live. They run through Cloudflare's Realtime SFU, with an app in your Cloudflare account.";
      export function Demo({ name, ok }: { name: string; ok: boolean }) {
        const mode = "dark";
        const check = name === "Sign in";
        const status = ok ? "Loading people…" : "No other people are available to message yet.";
        return (
          <ListRow name="Room-wide mentions">
            <input name="Search" type="button" />
            <button type="button" aria-label="Send message" title="Search">
              Sign in
            </button>
          </ListRow>
        );
      }
    `;
    const output = transformSourceToJapanese(input, "/repo/apps/web/src/components/demo.tsx", dict);
    expect(output).toContain("ルーム内のメンバーとリアルタイムで音声・ビデオ通話ができます");
    expect(output).toContain('name="ルーム全体メンション"');
    expect(output).toContain('<input name="Search" type="button" />');
    expect(output).toContain('name === "Sign in"');
    expect(output).toContain('"メッセージを送信できる他のメンバーがまだいません。"');
    expect(output).toContain('aria-label="メッセージを送信"');
    expect(output).toContain('title="検索"');
    expect(output).toContain("サインイン");
    expect(output).toContain('const mode = "dark"');
  });

  it("translates template expressions with Japanese word order", () => {
    const input = `
      export function Header({ room, count }: { room: string; count: number }) {
        return <div aria-label={\`\${count} unread\`}>{\`Welcome to #\${room}\`}</div>;
      }
    `;
    const output = transformSourceToJapanese(input, "/repo/apps/web/src/components/header.tsx", dict);
    expect(output).toContain('aria-label={`未読 ${count}件`}');
    expect(output).toContain("{`#${room} へようこそ`}");
  });

  it("translates label maps in allowed lib files", () => {
    const input = `
      export const FORMATTING_NAMES = {
        bold: "Bold",
        codeBlock: "Code block",
      };
    `;
    const output = transformSourceToJapanese(input, "/repo/apps/web/src/lib/formatting.ts", dict);
    expect(output).toContain('bold: "太字"');
    expect(output).toContain('codeBlock: "コードブロック"');
  });

  it("validates ja.json has no empty translations or mismatched template placeholders", () => {
    for (const [key, value] of Object.entries<string>(dict.messages)) {
      expect(key.length).toBeGreaterThan(0);
      expect(value.trim().length).toBeGreaterThan(0);
    }
    for (const [key, value] of Object.entries<string>(dict.templates)) {
      const srcSlots = [...key.matchAll(/\{(\d+)\}/g)].map((m) => m[1]).sort();
      const dstSlots = [...value.matchAll(/\{(\d+)\}/g)].map((m) => m[1]).sort();
      expect(dstSlots).toEqual(srcSlots);
    }
  });
});
