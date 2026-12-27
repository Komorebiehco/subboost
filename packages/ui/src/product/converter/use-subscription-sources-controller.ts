"use client";

import * as React from "react";
import { useShallow } from "zustand/react/shallow";
import { DEFAULT_NODE_NAME_TEMPLATE, formatNodeNameFromTemplate } from "@subboost/core/node-name-template";
import { normalizeSubscriptionImportErrorInfo } from "@subboost/core/subscription/import-error";
import type { ParsedNode } from "@subboost/core/types/node";
import { getNodeSourceIds, useConfigStore, type SourceType, type SubscriptionSource } from "@subboost/ui/store/config-store";
import { useUserStore } from "@subboost/ui/store/user-store";
import { toast } from "@subboost/ui/components/ui/toaster";
import { useProductInteractionAdapter, type ProductInteractionResult } from "@subboost/ui/product/interactions";
import { markSourceAsPendingImport } from "@subboost/ui/product/subscription/source-import-state";
import { moveSubscriptionSource } from "@subboost/ui/product/subscription/source-order";
import { editUrlRow, rowMembers, sourceRows, type EditorSource } from "@subboost/ui/product/subscription/url-source-rows";

export type SubscriptionSourcesMode = "quick" | "advanced";

type ExpandedSourceSnapshot = {
  id: string;
  content: string;
  tag: string;
  nameTemplate: string;
  useProxyProviders: boolean;
  sourceFetchMode: "server" | "browser" | "agent";
  sourceUserAgent: string;
  sourceDohUrl: string;
  proxyProviderUserAgent: string;
  userinfoUrl: string;
  userinfoUserAgent: string;
};

type Options = {
  mode: SubscriptionSourcesMode;
};

function createExpandedSourceSnapshot(source: SubscriptionSource): ExpandedSourceSnapshot {
  return {
    id: source.id,
    content: source.content,
    tag: (source.tag ?? "").trim(),
    nameTemplate: (source.nameTemplate ?? "").trim(),
    useProxyProviders: Boolean(source.useProxyProviders),
    sourceFetchMode: source.sourceFetchMode ?? "server",
    sourceUserAgent: (source.sourceUserAgent ?? "").trim(),
    sourceDohUrl: (source.sourceDohUrl ?? "").trim(),
    proxyProviderUserAgent: (source.proxyProviderUserAgent ?? "").trim(),
    userinfoUrl: (source.userinfoUrl ?? "").trim(),
    userinfoUserAgent: (source.userinfoUserAgent ?? "").trim(),
  };
}

function changedSinceSnapshot(source: SubscriptionSource, snapshot: ExpandedSourceSnapshot): boolean {
  const next = createExpandedSourceSnapshot(source);
  return (
    next.content !== snapshot.content ||
    next.tag !== snapshot.tag ||
    next.nameTemplate !== snapshot.nameTemplate ||
    next.useProxyProviders !== snapshot.useProxyProviders ||
    next.sourceFetchMode !== (snapshot.sourceFetchMode ?? "server") ||
    next.sourceUserAgent !== snapshot.sourceUserAgent ||
    next.sourceDohUrl !== (snapshot.sourceDohUrl ?? "") ||
    next.proxyProviderUserAgent !== snapshot.proxyProviderUserAgent ||
    next.userinfoUrl !== snapshot.userinfoUrl ||
    next.userinfoUserAgent !== snapshot.userinfoUserAgent
  );
}

function sourceMetaNeedsReimport(patch: Partial<SubscriptionSource>): boolean {
  return (
    Object.prototype.hasOwnProperty.call(patch, "tag") ||
    Object.prototype.hasOwnProperty.call(patch, "nameTemplate") ||
    Object.prototype.hasOwnProperty.call(patch, "useProxyProviders") ||
    Object.prototype.hasOwnProperty.call(patch, "sourceFetchMode") ||
    Object.prototype.hasOwnProperty.call(patch, "sourceUserAgent") ||
    Object.prototype.hasOwnProperty.call(patch, "sourceDohUrl") ||
    Object.prototype.hasOwnProperty.call(patch, "proxyProviderUserAgent") ||
    Object.prototype.hasOwnProperty.call(patch, "userinfoUrl") ||
    Object.prototype.hasOwnProperty.call(patch, "userinfoUserAgent")
  );
}

/** state-dir values of known Tailscale nodes, excluding those owned by one source. */
function collectTailscaleStateDirs(nodes: ParsedNode[], excludeSourceId?: string): unknown[] {
  return nodes
    .filter((node) => node.type === "tailscale" && !(excludeSourceId && getNodeSourceIds(node).includes(excludeSourceId)))
    .map((node) => (node as unknown as Record<string, unknown>)["state-dir"]);
}

function currentRow(id: string) {
  return sourceRows(useConfigStore.getState().sources).find((row) => row.id === id);
}

export function useSubscriptionSourcesController({ mode }: Options) {
  const { nodes, parseErrors, sources: storedSources, setSources, parseSingleSource } = useConfigStore(useShallow(
    ({ nodes, parseErrors, sources, setSources, parseSingleSource }) => ({ nodes, parseErrors, sources, setSources, parseSingleSource })
  ));
  const sources = React.useMemo(() => sourceRows(storedSources), [storedSources]);
  const { user } = useUserStore();
  const interactions = useProductInteractionAdapter();

  const [showAddMenu, setShowAddMenu] = React.useState(false);
  const [expandedSourceSnapshot, setExpandedSourceSnapshot] = React.useState<ExpandedSourceSnapshot | null>(null);
  const expandedSource = expandedSourceSnapshot
    ? sources.find((source) => source.id === expandedSourceSnapshot.id) ?? null : null;
  // The covered field need not rewrite a large draft while the dialog is editing it.
  const getInlineSourceContent = (source: SubscriptionSource) =>
    expandedSourceSnapshot?.id === source.id ? expandedSourceSnapshot.content : source.content;
  const openSourceEditor = React.useCallback((sourceId: string) => {
    const source = currentRow(sourceId);
    if (source) setExpandedSourceSnapshot(createExpandedSourceSnapshot(source));
  }, []);

  React.useEffect(() => {
    if (mode !== "advanced" || sources.length > 0) return;
    setSources([{ id: "1", type: "url", content: "", nameTemplate: DEFAULT_NODE_NAME_TEMPLATE }]);
  }, [mode, setSources, sources.length]);

  const expandedSourcePreviewName = React.useMemo(() => {
    if (!expandedSource) return "";
    return formatNodeNameFromTemplate({
      originName: "节点名称",
      tag: expandedSource.tag,
      template: expandedSource.nameTemplate,
    });
  }, [expandedSource]);

  const maxSourcesPerType = React.useMemo(() => {
    if (user?.isAdmin) return Number.POSITIVE_INFINITY;
    if (!user) return 2;
    const raw = user.quota?.maxImportSourcesPerType;
    return typeof raw === "number" && Number.isFinite(raw) && raw >= 0 ? Math.floor(raw) : 5;
  }, [user]);

  const nodeCount = nodes.length;
  const error = React.useMemo(
    () => normalizeSubscriptionImportErrorInfo(parseErrors[0] ?? null)?.message ?? null,
    [parseErrors]
  );
  const nodesByLinkId = React.useMemo(() => {
    const grouped = new Map<string, ParsedNode[]>();
    for (const node of nodes) {
      for (const sourceId of getNodeSourceIds(node)) {
        const current = grouped.get(sourceId);
        if (current) {
          current.push(node);
        } else {
          grouped.set(sourceId, [node]);
        }
      }
    }
    return grouped;
  }, [nodes]);
  const nodesBySourceId = React.useMemo(() => {
    const grouped = new Map(nodesByLinkId);
    for (const row of sources) {
      if (!row.links) continue;
      const members = row.links.flatMap((link) => nodesByLinkId.get(link.id) ?? []);
      grouped.set(row.id, [...new Set(members)]);
    }
    return grouped;
  }, [nodesByLinkId, sources]);

  const importRow = React.useCallback(async (row: EditorSource) => {
    const revision = useConfigStore.getState().draftRevision;
    for (const member of rowMembers(row)) {
      const state = useConfigStore.getState();
      // Don't start queued requests against an edited row or a replacement draft.
      if (state.draftRevision !== revision || !state.sources.includes(member)) break;
      await parseSingleSource(member.id);
    }
  }, [parseSingleSource]);

  const closeExpandedSourceEditor = React.useCallback(() => {
    const current = expandedSourceSnapshot
      ? currentRow(expandedSourceSnapshot.id)
      : null;
    if (
      current && expandedSourceSnapshot && !current.parsing &&
      changedSinceSnapshot(current, expandedSourceSnapshot)
    ) {
      void importRow(current);
    }
    setExpandedSourceSnapshot(null);
  }, [expandedSourceSnapshot, importRow]);

  const ensureSourceQuota = React.useCallback(
    (type: SourceType): boolean => {
      const used = storedSources.filter((source) => source.type === type).length;
      if (used < maxSourcesPerType) return true;
      toast({
        title: user ? `每种导入方式最多 ${maxSourcesPerType} 个` : "未登录用户每种导入方式最多 2 个（登录后可提升）",
        variant: "warning",
      });
      return false;
    },
    [maxSourcesPerType, storedSources, user]
  );

  const addSource = React.useCallback(
    (type: SourceType = "url") => {
      if (!ensureSourceQuota(type)) {
        setShowAddMenu(false);
        return;
      }
      const newSource: SubscriptionSource = {
        id: Date.now().toString(),
        type,
        content: "",
        nameTemplate: DEFAULT_NODE_NAME_TEMPLATE,
      };
      setSources([...storedSources, newSource]);
      interactions.sourceAdded?.({
        mode,
        sourceType: type,
        sourceCount: sources.length + 1,
      });
      setShowAddMenu(false);
    },
    [ensureSourceQuota, interactions, mode, setSources, sources.length, storedSources]
  );

  /** Write form-applied content and close the editor, importing at most once. */
  const applyExpandedSourceContent = React.useCallback(
    (content: string) => {
      if (!expandedSource || expandedSource.content === content) {
        closeExpandedSourceEditor();
        return;
      }
      const sourceId = expandedSource.id;
      setSources(storedSources.map((source) => (source.id === sourceId ? markSourceAsPendingImport({ ...source, content }) : source)));
      setExpandedSourceSnapshot(null);
      if (!expandedSource.parsing) void parseSingleSource(sourceId);
    },
    [closeExpandedSourceEditor, expandedSource, parseSingleSource, setSources, storedSources]
  );

  const expandedSourceTailscaleStateDirs = React.useMemo(
    () => collectTailscaleStateDirs(nodes, expandedSource?.id),
    [expandedSource?.id, nodes]
  );

  const removeSource = React.useCallback(
    (id: string) => {
      const rows = sourceRows(useConfigStore.getState().sources);
      if (rows.length <= 1) return;
      setSources(rows.filter((row) => row.id !== id).flatMap(rowMembers));
    },
    [setSources]
  );

  const updateSource = React.useCallback(
    (id: string, content: string) => {
      const { sources } = useConfigStore.getState();
      const rows = sourceRows(sources);
      const row = rows.find((item) => item.id === id);
      if (!row) return;
      const members = row.type === "url"
        ? editUrlRow(row, content)
        : [row.content === content ? row : markSourceAsPendingImport({ ...row, content })];
      const added = members.length - rowMembers(row).length;
      if (added > 0 && sources.filter((source) => source.type === "url").length + added > maxSourcesPerType) {
        toast({ title: `订阅链接最多 ${maxSourcesPerType} 条`, variant: "warning" });
        return;
      }
      setSources(rows.flatMap((item) => item === row ? members : rowMembers(item)));
    },
    [maxSourcesPerType, setSources]
  );

  const updateSourceMeta = React.useCallback(
    (id: string, patch: Partial<SubscriptionSource>) => {
      const { sources } = useConfigStore.getState();
      const row = currentRow(id);
      if (!row) return;
      const members = new Set(rowMembers(row));
      setSources(
        sources.map((source) => {
          if (!members.has(source)) return source;

          const next = { ...source, ...patch };
          const changed = (Object.keys(patch) as Array<keyof SubscriptionSource>).some((key) => source[key] !== next[key]);
          if (!changed) return source;

          return sourceMetaNeedsReimport(patch) ? markSourceAsPendingImport(next) : next;
        })
      );
    },
    [setSources]
  );

  const moveSource = React.useCallback(
    (sourceId: string, direction: "up" | "down" | number) => {
      const sources = sourceRows(useConfigStore.getState().sources);
      const nextSources = moveSubscriptionSource(sources, sourceId, direction);
      if (nextSources === sources) return;
      setSources(nextSources.flatMap(rowMembers));
    },
    [setSources]
  );

  const updateSourceType = React.useCallback(
    (id: string, type: SourceType) => {
      const { sources } = useConfigStore.getState();
      const rows = sourceRows(sources);
      const current = rows.find((source) => source.id === id);
      if (!current || current.type === type) return;

      const used = sources.filter((source) => source.type === type).length;
      if (used >= maxSourcesPerType) {
        toast({
          title: user ? `每种导入方式最多 ${maxSourcesPerType} 个` : "未登录用户每种导入方式最多 2 个（登录后可提升）",
          variant: "warning",
        });
        return;
      }

      setSources(
        rows.flatMap((row) => {
          if (row.id !== id) return rowMembers(row);
          const source = rowMembers(row)[0];

          return markSourceAsPendingImport({
            ...source,
            urlGroupId: undefined,
            urlGroupDraft: undefined,
            type,
            content: "",
            useProxyProviders: type === "url" ? Boolean(source.useProxyProviders) : undefined,
            sourceFetchMode: type === "url" ? source.sourceFetchMode : undefined,
            sourceUserAgent: type === "url" ? source.sourceUserAgent : undefined,
            sourceDohUrl: type === "url" ? source.sourceDohUrl : undefined,
            proxyProviderUserAgent: type === "url" ? source.proxyProviderUserAgent : undefined,
            userinfoUrl: type === "url" ? source.userinfoUrl : undefined,
            userinfoUserAgent: type === "url" ? source.userinfoUserAgent : undefined,
            lastParsedContent: undefined,
            lastParsedTag: undefined,
            lastParsedNameTemplate: undefined,
          });
        })
      );
    },
    [maxSourcesPerType, setSources, user]
  );

  const handleImportSource = React.useCallback(
    async (sourceId: string) => {
      const source = currentRow(sourceId);
      if (!source || !source.content.trim() || source.parsing) return;

      await importRow(source);

      const latestState = useConfigStore.getState();
      const latestSource = currentRow(sourceId) ?? source;
      const result: ProductInteractionResult = latestSource.parsed
        ? "success"
        : latestSource.error || latestSource.errorInfo
          ? "runtimeError"
          : "validationError";
      interactions.sourceImported?.({
        mode,
        sourceType: latestSource.type,
        result,
        sourceCount: latestState.sources.filter((item) => item.content.trim()).length,
        nodeCount: latestSource.nodeCount ?? 0,
        usesProxyProvider: Boolean(latestSource.useProxyProviders),
      });
    },
    [interactions, mode, importRow]
  );

  return {
    addSource,
    applyExpandedSourceContent,
    closeExpandedSourceEditor,
    expandedSourceTailscaleStateDirs,
    error,
    expandedSource,
    expandedSourcePreviewName,
    getInlineSourceContent,
    handleImportSource,
    maxSourcesPerType,
    moveSource,
    nodeCount,
    nodesBySourceId,
    removeSource,
    openSourceEditor,
    setShowAddMenu,
    showAddMenu,
    sources,
    updateSource,
    updateSourceMeta,
    updateSourceType,
  };
}
