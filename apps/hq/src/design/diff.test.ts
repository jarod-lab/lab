import { describe, expect, it } from "vitest"

import { diffLines } from "./diff"

describe("diffLines", () => {
  it("a, b, c against a, c, d is same a, del b, same c, add d", () => {
    expect(diffLines("a\nb\nc", "a\nc\nd")).toEqual([
      { kind: "same", text: "a" },
      { kind: "del", text: "b" },
      { kind: "same", text: "c" },
      { kind: "add", text: "d" },
    ])
  })
  it("equal texts are all same; empty sides are all add or all del", () => {
    expect(diffLines("a\nb", "a\nb").map((l) => l.kind)).toEqual(["same", "same"])
    expect(diffLines("", "a\nb")).toEqual([
      { kind: "add", text: "a" },
      { kind: "add", text: "b" },
    ])
    expect(diffLines("a", "")).toEqual([{ kind: "del", text: "a" }])
    expect(diffLines("", "")).toEqual([])
  })
  it("a replaced line is del then add", () => {
    expect(diffLines("a\nx\nc", "a\ny\nc")).toEqual([
      { kind: "same", text: "a" },
      { kind: "del", text: "x" },
      { kind: "add", text: "y" },
      { kind: "same", text: "c" },
    ])
  })
  it("replaying the diff rebuilds both sides", () => {
    const a = "<svg>\n  <rect/>\n  <circle/>\n</svg>"
    const b = "<svg>\n  <circle/>\n  <path/>\n  <rect/>\n</svg>"
    const d = diffLines(a, b)
    expect(
      d
        .filter((l) => l.kind !== "add")
        .map((l) => l.text)
        .join("\n"),
    ).toBe(a)
    expect(
      d
        .filter((l) => l.kind !== "del")
        .map((l) => l.text)
        .join("\n"),
    ).toBe(b)
  })
  it("a very large pair falls back to delete-all then add-all instead of a huge table", () => {
    const a = Array.from({ length: 6000 }, (_, i) => `a${i}`).join("\n")
    const b = Array.from({ length: 6000 }, (_, i) => `b${i}`).join("\n")
    const d = diffLines(a, b)
    expect(d).toHaveLength(12_000)
    expect(d.slice(0, 6000).every((l) => l.kind === "del")).toBe(true)
    expect(d.slice(6000).every((l) => l.kind === "add")).toBe(true)
  })
})
