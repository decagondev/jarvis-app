import { describe, expect, it } from "vitest";
import { parseSubject, REPO, renderChangelog, renderRelease } from "./changelog.mjs";

describe("changelog (S29)", () => {
  it("parses conventional subjects with their issue and PR numbers", () => {
    expect(parseSubject("feat(usage): add a usage dashboard (#37) (#88)")).toEqual({
      type: "feat",
      scope: "usage",
      description: "add a usage dashboard",
      refs: [37, 88],
      breaking: false,
    });
    expect(parseSubject("fix: stop the flaky test")).toMatchObject({ type: "fix", scope: null, refs: [] });
    expect(parseSubject("feat(api)!: drop v1 (#9)")).toMatchObject({ breaking: true, refs: [9] });
    expect(parseSubject("S19: Hands-free mode (#80)")).toMatchObject({ type: "feat", scope: "S19", refs: [80] });
    expect(parseSubject("Initial commit").type).toBe("other");
  });

  it("groups a release by type, linking each PR and leaving out release commits and others", () => {
    const md = renderRelease({
      version: "0.1.0",
      date: "2026-12-16",
      commits: [
        { hash: "a".repeat(40), subject: "chore(release): v0.1.0 (#92)" },
        { hash: "b".repeat(40), subject: "fix(chat): keep zero totals (#90)" },
        { hash: "c".repeat(40), subject: "feat(pwa): installable (#39) (#91)" },
        { hash: "d".repeat(40), subject: "docs: notes" },
        { hash: "e".repeat(40), subject: "Initial commit" },
      ],
    });
    expect(md).toContain(`## [0.1.0](${REPO}/releases/tag/v0.1.0) — 2026-12-16`);
    expect(md.indexOf("### Features")).toBeLessThan(md.indexOf("### Fixes"));
    expect(md).toContain(`- **pwa:** installable ([#91](${REPO}/pull/91))`);
    expect(md).toContain("- notes (ddddddd)");
    expect(md).not.toContain("v0.1.0 (#92)");
    expect(md).not.toContain("pull/92");
    expect(md).not.toContain("Initial commit");
  });

  it("starts with a heading and lists newest releases first", () => {
    const md = renderChangelog([
      { version: "Unreleased", date: null, commits: [{ hash: "f".repeat(40), subject: "feat: next" }] },
      { version: "0.1.0", date: "2026-12-16", commits: [{ hash: "a".repeat(40), subject: "feat: first" }] },
    ]);
    expect(md.startsWith("# Changelog\n")).toBe(true);
    expect(md.indexOf("## Unreleased")).toBeLessThan(md.indexOf("## [0.1.0]"));
    expect(md.endsWith("\n")).toBe(true);
  });
});
