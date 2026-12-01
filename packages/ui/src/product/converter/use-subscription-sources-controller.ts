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

export function useSubscriptionSourcesController({ mode }: Options) {
  const { nodes, parseErrors, sources, setSources, parseSingleSource } = useConfigStore(useShallow(
    ({ nodes, parseErrors, sources, setSources, parseSingleSource }) => ({ nodes, parseErrors, sources, setSources, parseSingleSource })
  ));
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
    const source = useConfigStore.getState().sources.find((item) => item.id === sourceId);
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
  const nodesBySourceId = React.useMemo(() => {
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

  const closeExpandedSourceEditor = React.useCallback(() => {
    const current = expandedSourceSnapshot
      ? useConfigStore.getState().sources.find((item) => item.id === expandedSourceSnapshot.id)
      : null;
    if (
      current && expandedSourceSnapshot && !current.parsing &&
      changedSinceSnapshot(current, expandedSourceSnapshot)
    ) {
      void parseSingleSource(current.id);
    }
    setExpandedSourceSnapshot(null);
  }, [expandedSourceSnapshot, parseSingleSource]);

  const ensureSourceQuota = React.useCallback(
    (type: SourceType): boolean => {
      const used = sources.filter((source) => source.type === type).length;
      if (used < maxSourcesPerType) return true;
      toast({
        title: user ? `每种导入方式最多 ${maxSourcesPerType} 个` : "未登录用户每种导入方式最多 2 个（登录后可提升）",
        variant: "warning",
      });
      return false;
    },
    [maxSourcesPerType, sources, user]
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
      setSources([...sources, newSource]);
      interactions.sourceAdded?.({
        mode,
        sourceType: type,
        sourceCount: sources.length + 1,
      });
      setShowAddMenu(false);
    },
    [ensureSourceQuota, interactions, mode, setSources, sources]
  );

  /** Write form-applied content and close the editor, importing at most once. */
  const applyExpandedSourceContent = React.useCallback(
    (content: string) => {
      if (!expandedSource || expandedSource.content === content) {
        closeExpandedSourceEditor();
        return;
      }
      const sourceId = expandedSource.id;
      setSources(sources.map((source) => (source.id === sourceId ? markSourceAsPendingImport({ ...source, content }) : source)));
      setExpandedSourceSnapshot(null);
      if (!expandedSource.parsing) void parseSingleSource(sourceId);
    },
    [closeExpandedSourceEditor, expandedSource, parseSingleSource, setSources, sources]
  );

  const expandedSourceTailscaleStateDirs = React.useMemo(
    () => collectTailscaleStateDirs(nodes, expandedSource?.id),
    [expandedSource?.id, nodes]
  );

  const removeSource = React.useCallback(
    (id: string) => {
      const { sources } = useConfigStore.getState();
      if (sources.length <= 1) return;
      setSources(sources.filter((source) => source.id !== id));
    },
    [setSources]
  );

  const updateSource = React.useCallback(
    (id: string, content: string) => {
      const { sources } = useConfigStore.getState();
      setSources(
        sources.map((source) => {
          if (source.id !== id) return source;
          if (source.content === content) return source;
          return markSourceAsPendingImport({ ...source, content });
        })
      );
    },
    [setSources]
  );

  const updateSourceMeta = React.useCallback(
    (id: string, patch: Partial<SubscriptionSource>) => {
      const { sources } = useConfigStore.getState();
      setSources(
        sources.map((source) => {
          if (source.id !== id) return source;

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
      const { sources } = useConfigStore.getState();
      const nextSources = moveSubscriptionSource(sources, sourceId, direction);
      if (nextSources === sources) return;
      setSources(nextSources);
    },
    [setSources]
  );

  const updateSourceType = React.useCallback(
    (id: string, type: SourceType) => {
      const { sources } = useConfigStore.getState();
      const current = sources.find((source) => source.id === id);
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
        sources.map((source) => {
          if (source.id !== id) return source;

          return markSourceAsPendingImport({
            ...source,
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
      const { sources } = useConfigStore.getState();
      const source = sources.find((item) => item.id === sourceId);
      if (!source || !source.content.trim() || source.parsing) return;

      await parseSingleSource(sourceId);

      const latestState = useConfigStore.getState();
      const latestSource = latestState.sources.find((item) => item.id === sourceId) ?? source;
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
    [interactions, mode, parseSingleSource]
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
