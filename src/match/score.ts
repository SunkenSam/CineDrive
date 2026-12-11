import { normalizeTitle } from '../parse/parser';
import { MatchStatus } from '../types';

function wordSet(text: string): Set<string> {
  const norm = normalizeTitle(text);
  if (!norm) return new Set();
  return new Set(norm.split(' ').filter(Boolean));
}

/**
 * Dice coefficient on word sets (0 to 1), with exact-substring bonus for concise titles.
 */
export function titleSimilarity(a: string, b: string): number {
  const normA = normalizeTitle(a);
  const normB = normalizeTitle(b);
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;

  const setA = wordSet(normA);
  const setB = wordSet(normB);
  if (setA.size === 0 || setB.size === 0) return 0;

  let intersection = 0;
  for (const w of setA) {
    if (setB.has(w)) intersection++;
  }
  const dice = (2 * intersection) / (setA.size + setB.size);

  // Small prefix/containment boost when e.g. "Frieren" vs "Frieren Beyond Journey's End"
  if (normB.startsWith(normA + ' ') || normA.startsWith(normB + ' ')) {
    return Math.min(0.95, Math.max(dice, 0.82));
  }

  return dice;
}

export interface ScoreCandidateInput {
  queryTitle: string;
  queryYear?: number;
  candidateTitles: (string | undefined)[];
  candidateYear?: number;
  popularity?: number;
}

export function scoreMatchCandidate(input: ScoreCandidateInput): number {
  let bestTitleScore = 0;
  for (const cand of input.candidateTitles) {
    if (!cand) continue;
    const s = titleSimilarity(input.queryTitle, cand);
    if (s > bestTitleScore) bestTitleScore = s;
  }

  let score = bestTitleScore;

  if (input.queryYear && input.candidateYear) {
    const diff = Math.abs(input.queryYear - input.candidateYear);
    if (diff === 0) score += 0.25;
    else if (diff === 1) score += 0.1;
    else score -= 0.2;
  }

  // Popularity acts only as a tiny tiebreaker (max +0.025)
  if (input.popularity && input.popularity > 0) {
    score += Math.min(0.025, Math.log10(input.popularity + 1) * 0.008);
  }

  return Math.max(0, Math.min(1.25, score));
}

export function classifyMatchScore(score: number): MatchStatus {
  if (score >= 0.8) return 'matched';
  if (score >= 0.6) return 'low_confidence';
  return 'unmatched';
}

export function buildQueryVariants(title: string, year?: number, folderTitle?: string): { query: string; year?: number }[] {
  const variants: { query: string; year?: number }[] = [];
  const seen = new Set<string>();

  const push = (q: string, y?: number) => {
    const clean = q.trim();
    if (!clean) return;
    const key = `${clean.toLowerCase()}|${y ?? ''}`;
    if (!seen.has(key)) {
      seen.add(key);
      variants.push({ query: clean, year: y });
    }
  };

  if (year) push(title, year);
  push(title, undefined);

  const beforeColon = title.split(/[:\-–—]/)[0]?.trim();
  if (beforeColon && beforeColon.length >= 3 && beforeColon !== title) {
    if (year) push(beforeColon, year);
    push(beforeColon, undefined);
  }

  if (folderTitle && folderTitle.toLowerCase() !== title.toLowerCase()) {
    if (year) push(folderTitle, year);
    push(folderTitle, undefined);
  }

  return variants;
}
