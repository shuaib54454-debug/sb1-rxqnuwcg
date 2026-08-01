import { computeCheckDigit } from "./mrz";

// OCR post-processing tuned for ICAO TD3 passport MRZ.
// The MRZ uses only A-Z 0-9 and '<'. We aggressively clean toward that charset
// and then use the check-digit math to repair likely single-character OCR errors.

const MRZ_OK = new Set("ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<".split(""));

/** Common OCR confusions in MRZ context (visual similarity). */
const CONFUSIONS: Record<string, string> = {
  O: "0", Q: "0", D: "0", "0": "O", "1": "I", I: "1", L: "1", "|": "1",
  S: "5", "5": "S", B: "8", "8": "B", Z: "2", "2": "Z", G: "6", "6": "G",
  T: "7", "7": "T", U: "V", V: "U", "&": "8", "@": "0", $: "S", "~": "<",
  "€": "C", "€€": "C",
};

function cleanChar(ch: string): string {
  if (MRZ_OK.has(ch)) return ch;
  if (ch === " ") return "<";
  const upper = ch.toUpperCase();
  if (MRZ_OK.has(upper)) return upper;
  return CONFUSIONS[ch] ?? CONFUSIONS[upper] ?? "<";
}

export function cleanMrzText(raw: string): string {
  // Split into lines, keep only lines that look like MRZ (long, mostly MRZ chars).
  const lines = raw
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const scored = lines.map((l) => {
    let ok = 0;
    for (const ch of l) {
      if (MRZ_OK.has(ch.toUpperCase()) || ch === " " || ch === "<") ok++;
    }
    return { line: l, score: ok / l.length, len: l.length };
  });

  // Prefer lines that are long and mostly MRZ-like.
  const candidates = scored
    .filter((s) => s.len >= 30 && s.score > 0.7)
    .sort((a, b) => b.len - a.len)
    .slice(0, 4)
    .map((s) => s.line);

  // If we didn't find enough, relax threshold.
  if (candidates.length < 2) {
    const relaxed = scored
      .filter((s) => s.len >= 20)
      .sort((a, b) => b.len - a.len)
      .slice(0, 4)
      .map((s) => s.line);
    candidates.push(...relaxed);
  }

  // Normalize each candidate.
  const normalized = candidates.map((line) =>
    line
      .split("")
      .map((c) => cleanChar(c))
      .join("")
  );

  // We want exactly two lines of 44 chars. Find the pair that best matches
  // the TD3 structure: line1 starts with P, line2 is mostly digits.
  const pairs: { l1: string; l2: string; score: number }[] = [];
  for (let i = 0; i < normalized.length; i++) {
    for (let j = 0; j < normalized.length; j++) {
      if (i === j) continue;
      const l1 = normalized[i].padEnd(44, "<").slice(0, 44);
      const l2 = normalized[j].padEnd(44, "<").slice(0, 44);
      let score = 0;
      if (l1[0] === "P") score += 2;
      if (l1[1] === "<") score += 1;
      if (/[A-Z0-9<]/.test(l2[0])) score += 1;
      // line 2 should have digits around dates
      const digitRatio = (l2.slice(13, 20).match(/\d/g)?.length ?? 0) / 7;
      score += digitRatio;
      pairs.push({ l1, l2, score });
    }
  }
  pairs.sort((a, b) => b.score - a.score);

  if (pairs.length === 0) {
    // Last resort: return first two normalized lines.
    return normalized.slice(0, 2).join("\n");
  }

  const best = pairs[0];
  return `${best.l1}\n${best.l2}`;
}

/**
 * Attempt to repair a single-character OCR error in a field by brute-forcing
 * each position to match its check digit. Returns the repaired value or null.
 */
export function repairWithCheckDigit(
  value: string,
  checkDigit: string,
): string | null {
  if (computeCheckDigit(value) === checkDigit) return value;
  const candidates = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ<".split("");
  for (let i = 0; i < value.length; i++) {
    const orig = value[i];
    for (const c of candidates) {
      if (c === orig) continue;
      const trial = value.slice(0, i) + c + value.slice(i + 1);
      if (computeCheckDigit(trial) === checkDigit) {
        return trial;
      }
    }
  }
  return null;
}
