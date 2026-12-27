import { describe, expect, it } from "vitest";
import { normalizeSavedSourcesForPersistence } from "./saved-sources";

describe("normalizeSavedSourcesForPersistence", () => {
  it("keeps URL row membership across saves, without persisting the editor draft", () => {
    const sources = normalizeSavedSourcesForPersistence([
      { id: "b", type: "url", urlGroupId: "a", content: "https://b.example/sub", urlGroupDraft: "draft" },
      { id: "a", type: "url", urlGroupId: "a", content: "https://a.example/sub" },
      { id: "other", type: "nodes", content: "ss://node", urlGroupId: "a" },
    ], { splitUrlLines: true });
    expect(sources).toEqual([
      { id: "b", type: "url", urlGroupId: "a", content: "https://b.example/sub" },
      { id: "a", type: "url", urlGroupId: "a", content: "https://a.example/sub" },
      { id: "other", type: "nodes", content: "ss://node" },
    ]);
  });

  it("preserves supported fetch modes only for URL sources", () => {
    const sources = normalizeSavedSourcesForPersistence([
      { id: "agent", type: "url", content: "https://source.example/sub", sourceFetchMode: "agent" },
      { id: "browser", type: "url", content: "https://source.example/sub", sourceFetchMode: "browser" },
      { id: "invalid", type: "url", content: "https://source.example/sub", sourceFetchMode: "other" },
      { id: "yaml", type: "yaml", content: "proxies: []", sourceFetchMode: "agent" },
    ]);
    expect(sources.map(s => s.sourceFetchMode)).toEqual(["agent", "browser", undefined, undefined]);
  });
  it("normalizes URL sources and preserves supported source metadata", () => {
    expect(
      normalizeSavedSourcesForPersistence([
        {
          id: " src-1 ",
          type: "url",
          content: " https://example.com/sub&token=abc ",
          useProxyProviders: true,
          sourceUserAgent: " Clash.Meta/1.19.24 ",
          sourceDohUrl: " https://223.5.5.5/dns-query ",
          proxyProviderUserAgent: " FlClash/0.8.92 ",
          userinfoUrl: " https://info.example/user&token=abc ",
          userinfoUserAgent: " LocalAgent/1.0 ",
          subscriptionUserInfo: {
            upload: 1024,
            download: -1,
            total: 4096,
            expire: 1893456000,
          },
          tag: " premium ",
          nameTemplate: " {name} ",
          lastParsedContent: " https://old.example/sub&token=old ",
          lastParsedTag: " old-tag ",
          lastParsedNameTemplate: " old-{name} ",
        },
      ])
    ).toEqual([
      {
        id: "src-1",
        type: "url",
        content: "https://example.com/sub?token=abc",
        useProxyProviders: true,
        sourceUserAgent: "Clash.Meta/1.19.24",
        sourceDohUrl: "https://223.5.5.5/dns-query",
        proxyProviderUserAgent: "FlClash/0.8.92",
        userinfoUrl: "https://info.example/user?token=abc",
        userinfoUserAgent: "LocalAgent/1.0",
        subscriptionUserInfo: {
          upload: 1024,
          total: 4096,
          expire: 1893456000,
        },
        tag: "premium",
        nameTemplate: "{name}",
        lastParsedContent: "https://old.example/sub?token=old",
        lastParsedTag: "old-tag",
        lastParsedNameTemplate: "old-{name}",
      },
    ]);
  });

  it("creates fallback URL sources when no saved sources are valid", () => {
    expect(
      normalizeSavedSourcesForPersistence([{ id: "bad", type: "url", content: "   " }], {
        fallbackUrls: [" https://fallback.example/sub ", "", 42],
      })
    ).toEqual([
      {
        id: "source_1",
        type: "url",
        content: "https://fallback.example/sub",
        lastParsedContent: "https://fallback.example/sub",
      },
    ]);
  });

  it("splits multi-line URL sources while keeping stable preferred ids", () => {
    expect(
      normalizeSavedSourcesForPersistence(
        [
          {
            id: "src-1",
            type: "url",
            content: "https://a.example/sub\n\n https://b.example/sub ",
            userinfoUserAgent: "Agent/1.0",
            tag: "tag-a",
            nameTemplate: "{name}",
          },
        ],
        {
          idFactory: () => "generated-id",
          splitUrlLines: true,
        }
      )
    ).toEqual([
      {
        id: "src-1",
        type: "url",
        content: "https://a.example/sub",
        userinfoUserAgent: "Agent/1.0",
        tag: "tag-a",
        nameTemplate: "{name}",
      },
      {
        id: "src-1-2",
        type: "url",
        content: "https://b.example/sub",
        userinfoUserAgent: "Agent/1.0",
        tag: "tag-a",
        nameTemplate: "{name}",
      },
    ]);
  });

  it("deduplicates repeated preferred ids across valid sources", () => {
    expect(
      normalizeSavedSourcesForPersistence([
        { id: "same", type: "yaml", content: "proxies: []" },
        { id: "same", type: "nodes", content: "[]" },
      ]).map((source) => source.id)
    ).toEqual(["same", "same-2"]);
  });

  it("drops empty or invalid source subscription userinfo", () => {
    expect(
      normalizeSavedSourcesForPersistence([
        {
          id: "empty",
          type: "yaml",
          content: "proxies: []",
          subscriptionUserInfo: { upload: -1, expire: 1 },
        },
        {
          id: "bad",
          type: "nodes",
          content: "trojan://secret@example.com:443#Node",
          subscriptionUserInfo: "upload=1",
        },
      ])
    ).toEqual([
      {
        id: "empty",
        type: "yaml",
        content: "proxies: []",
      },
      {
        id: "bad",
        type: "nodes",
        content: "trojan://secret@example.com:443#Node",
      },
    ]);
  });
});
