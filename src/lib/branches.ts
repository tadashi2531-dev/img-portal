export type BranchKey = "shimane" | "miyagi";

export type BranchProfile = {
  companyName: string;
  lines: string[];
};

export type BranchMap = Record<BranchKey, BranchProfile>;

export const BRANCH_LABEL: Record<BranchKey, string> = {
  shimane: "島根本社",
  miyagi: "宮城営業所",
};

export const DEFAULT_BRANCHES: BranchMap = {
  shimane: {
    companyName: "IMG株式会社",
    lines: ["〒699-1113 島根県雲南市加茂町東谷26番地2", "TEL 090-9827-5003", "MAIL img.co.ltd@ymail.ne.jp"],
  },
  miyagi: {
    companyName: "IMG株式会社 宮城営業所",
    lines: [
      "宮城県黒川郡大和町吉岡天皇寺東12-10 A-101",
      "（本社:島根県雲南市加茂町東谷26番地2）",
      "TEL 090-9827-5003",
      "MAIL img.co.ltd@ymail.ne.jp",
    ],
  },
};

export function isBranchKey(value: unknown): value is BranchKey {
  return value === "shimane" || value === "miyagi";
}

function linesOf(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return fallback;
  const lines = value.map((item) => (typeof item === "string" ? item.trim() : "")).filter((item) => item !== "");
  return lines.length > 0 ? lines : fallback;
}

export function parseBranches(value: unknown): BranchMap {
  const row = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const shimane = row.shimane && typeof row.shimane === "object" ? (row.shimane as Record<string, unknown>) : {};
  const miyagi = row.miyagi && typeof row.miyagi === "object" ? (row.miyagi as Record<string, unknown>) : {};
  return {
    shimane: {
      companyName: typeof shimane.companyName === "string" && shimane.companyName.trim() ? shimane.companyName.trim() : DEFAULT_BRANCHES.shimane.companyName,
      lines: linesOf(shimane.lines, DEFAULT_BRANCHES.shimane.lines),
    },
    miyagi: {
      companyName: typeof miyagi.companyName === "string" && miyagi.companyName.trim() ? miyagi.companyName.trim() : DEFAULT_BRANCHES.miyagi.companyName,
      lines: linesOf(miyagi.lines, DEFAULT_BRANCHES.miyagi.lines),
    },
  };
}

export function branchProfile(branches: BranchMap, key: BranchKey): BranchProfile {
  return branches[key] ?? DEFAULT_BRANCHES[key];
}
