import { tryNormalizeSubscriptionUrlInput } from "@subboost/core/subscription/url-input";
import { mergeSubscriptionUserInfo, type SubscriptionUserInfo } from "@subboost/core/subscription/subscription-userinfo";
import type { SubscriptionSource } from "@subboost/ui/store/config-store";
import { markSourceAsPendingImport } from "./source-import-state";

export type EditorSource = SubscriptionSource & { links?: SubscriptionSource[] };

export function rowMembers(row: EditorSource): SubscriptionSource[] {
  return row.links ?? [row];
}

// Only the editor groups links. The store, generator and refresh job always see one URL per source.
export function sourceRows(sources: SubscriptionSource[]): EditorSource[] {
  if (!sources.some((s) => s.urlGroupId)) return sources;
  const rows: EditorSource[] = [];
  const groups = new Map<string, SubscriptionSource[]>();
  const standalone = new Set(sources.filter((s) => !s.urlGroupId).map((s) => s.id));
  for (const source of sources) {
    const id = source.urlGroupId;
    if (source.type !== "url" || !id || standalone.has(id)) {
      rows.push(source);
      continue;
    }
    let links = groups.get(id);
    if (!links) {
      links = [];
      groups.set(id, links);
      rows.push({ ...source, id, links });
    }
    links.push(source);
  }
  for (const row of rows) {
    const { links } = row;
    if (!links) continue;
    row.content = row.urlGroupDraft ?? links.map((link) => link.content).join("\n");
    if (links.length === 1) continue;
    row.parsing = links.some((link) => link.parsing);
    row.parsed = links.every((link) => link.parsed);
    const info: SubscriptionUserInfo = {};
    const failures: string[] = [];
    const sharedInfo = new Set<string>();
    for (const [index, link] of links.entries()) {
      if (link.subscriptionUserInfo && (!link.userinfoUrl || !sharedInfo.has(link.userinfoUrl))) {
        mergeSubscriptionUserInfo(info, link.subscriptionUserInfo);
        if (link.userinfoUrl) sharedInfo.add(link.userinfoUrl);
      }
      const message = link.errorInfo?.message || link.error;
      if (message) failures.push(`第 ${index + 1} 条：${message}`);
    }
    row.subscriptionUserInfo = info;
    row.error = failures.join("\n") || undefined;
    const errorInfo = links.find((link) => link.errorInfo)?.errorInfo;
    row.errorInfo = failures.length === 1 && errorInfo ? { ...errorInfo, message: failures[0] } : undefined;
    row.nodeCount = links.some((link) => link.nodeCount !== undefined)
      ? links.reduce((sum, link) => sum + (link.nodeCount ?? 0), 0) : undefined;
  }
  return rows;
}

function urlKey(value: string): string {
  return tryNormalizeSubscriptionUrlInput(value) ?? value.trim();
}

function newLinkId(): string {
  // randomUUID is unavailable on plain HTTP LAN deployments.
  return crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join("-");
}

export function editUrlRow(row: EditorSource, draft: string): SubscriptionSource[] {
  const previous = rowMembers(row);
  if (row.content === draft) return previous;
  if (!row.links && !/[\r\n]/.test(draft) && draft === draft.trim()) {
    return [markSourceAsPendingImport({ ...row, content: draft })];
  }
  const lines = new Map<string, string>();
  for (const raw of draft.split(/\r\n?|\n/)) {
    const value = raw.trim();
    if (!value) continue;
    const key = urlKey(value);
    if (!lines.has(key)) lines.set(key, value);
  }
  if (!lines.size) lines.set("", "");

  // Reserve exact matches first: inserting or removing the first line must not reassign later nodes.
  const byUrl = new Map(previous.map((source) => [urlKey(source.content), source]));
  const unmatched = [...byUrl].filter(([key]) => !lines.has(key)).map(([, source]) => source);
  let next = 0;
  const values = [...lines.values()].join("\n");
  return [...lines].map(([key, content], index) => {
    const existing = byUrl.get(key) ?? unmatched[next++];
    const source = existing ?? {
      ...previous[0],
      id: newLinkId(),
      lastParsedContent: undefined,
      lastParsedTag: undefined,
      lastParsedNameTemplate: undefined,
    };
    const updated = existing && existing.content === content
      ? existing : markSourceAsPendingImport({ ...source, content });
    const grouped = lines.size > 1 || updated.id !== row.id || values !== draft;
    return {
      ...updated,
      urlGroupId: grouped ? row.id : undefined,
      urlGroupDraft: index === 0 && values !== draft ? draft : undefined,
    };
  });
}
