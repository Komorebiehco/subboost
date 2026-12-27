import { describe, expect, it } from "vitest";
import type { SubscriptionSource } from "@subboost/ui/store/config-store";
import { editUrlRow, rowMembers, sourceRows } from "./url-source-rows";

const a = "https://a.example/sub";
const b = "https://b.example/sub";
const first: SubscriptionSource = {
  type: "url", id: "first", content: a, lastParsedContent: a, parsed: true, nodeCount: 1,
  sourceFetchMode: "browser", sourceUserAgent: "Test", tag: "one", nameTemplate: "{tag}-{name}",
};

describe("subscription URL rows", () => {
  it("preserves typed line breaks, trims and normalizes for deduplication only", () => {
    const draft = ` ${a} \r\n\r\n${b}&token=abc\r${b}?token=abc\n`;
    const members = editUrlRow(first, draft);
    expect(members.map((s) => s.content)).toEqual([a, b + "&token=abc"]);
    expect(members[1]).toMatchObject({
      parsed: false, tag: "one", nameTemplate: "{tag}-{name}", sourceUserAgent: "Test", sourceFetchMode: "browser",
    });
    expect(members[1].lastParsedContent).toBeUndefined();
    expect(members[1].nodeCount).toBeUndefined();
    expect(sourceRows(members)[0].content).toBe(draft);
    expect(sourceRows(editUrlRow(first, a + "\n"))[0].content).toBe(a + "\n");
  });

  it("preserves IDs through insertion, reorder, removal of the original link and reload", () => {
    const links = editUrlRow(first, b + "\n" + a);
    const [second, original] = links;
    expect(second.id).not.toBe(first.id);
    expect(original).toMatchObject(first);
    const [row] = sourceRows(links);
    expect(row.id).toBe(first.id);
    const reversed = editUrlRow(row, a + "\n" + b);
    expect(reversed.map((s) => s.id)).toEqual([first.id, second.id]);
    const onlyB = editUrlRow(sourceRows(reversed)[0], b);
    expect(onlyB.map((s) => s.id)).toEqual([second.id]);
    const [restored] = sourceRows(JSON.parse(JSON.stringify(onlyB)));
    expect(restored).toMatchObject({ id: first.id, content: b });
    expect(rowMembers(restored)).toEqual(onlyB);
    const [empty] = editUrlRow(restored, "");
    expect(empty).toMatchObject({ content: "", parsed: false });
  });

  it("keeps existing separate rows separate even with identical URLs", () => {
    const sources = [first, { ...first, id: "other" }];
    expect(sourceRows(sources)).toBe(sources);
    const grouped = editUrlRow(first, a + "\n" + b);
    const rows = sourceRows([...grouped, sources[1]]);
    expect(rows).toHaveLength(2);
    expect(rows.flatMap(rowMembers)).toEqual([...grouped, sources[1]]);
  });

  it("reports failures without losing the successfully imported links", () => {
    const [one, two] = editUrlRow(first, a + "\n" + b);
    const [row] = sourceRows([one, { ...two, error: "timeout" }]);
    expect(row).toMatchObject({ parsed: false, nodeCount: 1, error: "第 2 条：timeout" });
    expect(sourceRows([one, { ...two, parsing: true }])[0].parsing).toBe(true);
  });
});
