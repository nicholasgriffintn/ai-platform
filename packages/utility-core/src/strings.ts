export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export interface TextMatchRange {
  start: number;
  end: number;
}

export function findTextMatchRanges(value: string, terms: readonly string[]): TextMatchRange[] {
  const alternatives = [
    ...new Set(terms.map((term) => term.trim()).filter((term) => term.length > 1)),
  ]
    .sort((left, right) => right.length - left.length)
    .map(escapeRegExp);

  if (alternatives.length === 0) {
    return [];
  }

  const matcher = new RegExp(alternatives.join("|"), "giu");
  const ranges: TextMatchRange[] = [];

  for (const match of value.matchAll(matcher)) {
    if (match.index !== undefined) {
      ranges.push({ start: match.index, end: match.index + match[0].length });
    }
  }

  return ranges;
}

let naturalTextCollator: Intl.Collator | undefined;

export function compareNaturalText(left: string, right: string): number {
  naturalTextCollator ??= new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

  return naturalTextCollator.compare(left, right);
}

export function parseCommaSeparatedList(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function splitNonEmptyLines(value: string): string[] {
  return value
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean);
}

export const parseCommaSeparatedTags = parseCommaSeparatedList;

export function splitWords(text: string): string[] {
  const trimmed = text.trim();

  return trimmed ? trimmed.split(/\s+/) : [];
}

export function getWordCount(text: string): number {
  return splitWords(text).length;
}

export function getCharCount(text: string): number {
  return text.length;
}

export function formatTextWithSpacing(existingText: string, newText: string): string {
  if (existingText && !existingText.endsWith(" ") && !newText.startsWith(" ")) {
    return `${existingText} ${newText}`;
  }

  return existingText + newText;
}

export function splitTitleAndContent(text: string): [string, string] {
  const [firstLine = "", ...rest] = text.split("\n");

  return [firstLine, rest.join("\n")];
}

export function capitaliseFirst(value: string): string {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

export function titleCaseSlug(value: string): string {
  return value
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map(capitaliseFirst)
    .join(" ");
}

export function normaliseComparableText(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const HEADLINE_SITE_SEPARATORS = [" | ", " - ", " – ", " — ", " · "];

export function comparableHeadline(title: string): string {
  const cut = Math.max(
    ...HEADLINE_SITE_SEPARATORS.map((separator) => title.lastIndexOf(separator)),
  );

  return normaliseComparableText(cut > 0 ? title.slice(0, cut) : title);
}

const HEADLINE_FILLER_WORDS = new Set(
  "a about after amid an and are as at be been but by can could for from get gets had has have he her his how i in into is it its just may might more most new no not now of on or our out over said say says she than that the their then these they this those to up was we were what when where which who whom why will with would you your".split(
    " ",
  ),
);
const SAME_STORY_MIN_SHARED_TERMS = 3;
const SAME_STORY_CONFIDENT_SHARED_TERMS = 4;
const SAME_STORY_MIN_OVERLAP = 0.5;
const SAME_STORY_CONFIDENT_OVERLAP = 0.6;

function singularTerm(word: string): string {
  return word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word;
}

export function headlineTerms(text: string): Set<string> {
  return new Set(
    normaliseComparableText(text)
      .split(" ")
      .filter(
        (word) => !HEADLINE_FILLER_WORDS.has(word) && (word.length > 2 || /^\d+$/u.test(word)),
      )
      .map(singularTerm),
  );
}

export function isSameStory(left: ReadonlySet<string>, right: ReadonlySet<string>): boolean {
  const shared = [...left].filter((term) => right.has(term)).length;
  const overlap = shared / Math.max(1, Math.min(left.size, right.size));

  return (
    (shared >= SAME_STORY_CONFIDENT_SHARED_TERMS && overlap >= SAME_STORY_MIN_OVERLAP) ||
    (shared >= SAME_STORY_MIN_SHARED_TERMS && overlap >= SAME_STORY_CONFIDENT_OVERLAP)
  );
}

export function normalizeStatus(status?: string): string {
  return status?.toLowerCase() ?? "";
}

export function humaniseIdentifier(value: string): string {
  if (!value || value === "*") {
    return "General";
  }

  const spaced = value.replace(/[_-]/g, " ").trim();

  return capitaliseFirst(spaced);
}

export function identifierToWords(value: string): string {
  return value.replace(/[_-]+/g, " ").trim().toLowerCase();
}

export function formatConjunctionList(items: readonly string[]): string {
  return new Intl.ListFormat("en-GB", { type: "conjunction" }).format(items);
}

export function joinNonEmptyStrings(
  parts: Array<string | null | undefined>,
  separator = " ",
): string {
  return parts
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part))
    .join(separator);
}

export function escapeHtml(value: string): string {
  return value.replace(
    /[&<>'"]/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        "'": "&#39;",
        '"': "&quot;",
      })[character] ?? character,
  );
}

const SEARCH_STOP_WORDS = new Set([
  "a",
  "an",
  "and",
  "at",
  "by",
  "for",
  "from",
  "in",
  "into",
  "is",
  "it",
  "me",
  "of",
  "on",
  "or",
  "that",
  "the",
  "this",
  "to",
  "with",
]);

export function searchTerms(value: string): string[] {
  const terms = value
    .toLowerCase()
    .split(/[^a-z0-9]+/u)
    .filter((term) => term.length > 1 && !SEARCH_STOP_WORDS.has(term));

  return Array.from(new Set(terms));
}

export function slugify(value: string, maxLength?: number): string {
  const collapsed = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-");
  const bounded = maxLength === undefined ? collapsed : collapsed.slice(0, maxLength);

  return bounded.replace(/^-|-$/gu, "");
}

export function claimUniqueSlug(base: string, taken: Set<string>): string {
  let candidate = base;
  let suffix = 2;

  while (taken.has(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }

  taken.add(candidate);

  return candidate;
}

export function trimTrailingCharacters(value: string, characters: string): string {
  let end = value.length;

  while (end > 0 && characters.includes(value[end - 1])) {
    end -= 1;
  }

  return end === value.length ? value : value.slice(0, end);
}

export function truncateText(value: string, maxLength: number): string {
  if (value.length <= maxLength) {
    return value;
  }

  return `${value.slice(0, maxLength).trimEnd()}…`;
}

export function truncateForModel(value: string, maxChars: number): string {
  if (value.length <= maxChars) {
    return value;
  }

  return `${value.slice(0, maxChars)}\n... (truncated)`;
}

export function truncateSingleLine(value: string, maxCharacters: number): string {
  const normalised = value.replace(/\s+/g, " ").trim();

  return normalised.length <= maxCharacters
    ? normalised
    : `${normalised.slice(0, Math.max(0, maxCharacters - 3))}...`;
}

export function truncateToWords(input: string, maxWords: number): string {
  const matches = input.match(/\S+\s*/g);

  if (!matches || matches.length <= maxWords) {
    return input;
  }

  return matches.slice(0, maxWords).join("").trimEnd();
}

export function shortenHash(value: string, length = 7): string {
  return /^[0-9a-f]{40,64}$/.test(value) ? value.slice(0, length) : value;
}

export function isGitCommitSha(value: string): boolean {
  return /^[0-9a-f]{40}$/.test(value);
}

export function decodeXmlEntities(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

export function excerptAround(text: string, terms: readonly string[], maxLength: number): string {
  const compact = text.replace(/\s+/g, " ").trim();

  if (compact.length <= maxLength) {
    return compact;
  }

  const lowered = compact.toLowerCase();
  const matchIndex = terms
    .map((term) => lowered.indexOf(term.toLowerCase()))
    .filter((index) => index >= 0)
    .reduce((earliest, index) => Math.min(earliest, index), Number.POSITIVE_INFINITY);
  const anchor = Number.isFinite(matchIndex) ? matchIndex : 0;
  const start = Math.max(
    0,
    Math.min(anchor - Math.floor(maxLength / 3), compact.length - maxLength),
  );
  const end = start + maxLength;

  return `${start > 0 ? "…" : ""}${compact.slice(start, end).trim()}${end < compact.length ? "…" : ""}`;
}

export function quoteShellArgument(value: string): string {
  return `'${value.replace(/'/g, `'"'"'`)}'`;
}

export function keepDigits(value: string, maxLength = Number.POSITIVE_INFINITY): string {
  return value.replace(/\D/g, "").slice(0, maxLength);
}

export function deriveTaskPrefix(name: string): string {
  const words = name
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((word) => /^[A-Z]/.test(word));

  if (words.length === 0) {
    return "TSK";
  }

  const initials = words.length > 1 ? words.map((word) => word[0]).join("") : "";
  const prefix = (initials.length >= 2 ? initials : words[0].replace(/[^A-Z]/g, "")).slice(0, 4);

  return prefix.length >= 2 ? prefix : "TSK";
}

export function extractMentions(text: string): string[] {
  const mentions = text.match(/(?:^|[\s(])@([\p{L}\p{N}_-]{2,40})/gu) ?? [];

  return [
    ...new Set(
      mentions.map((mention) =>
        mention
          .trim()
          .replace(/^[(@]+/, "")
          .toLowerCase(),
      ),
    ),
  ];
}

export function initialsOf(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "?"
  );
}

export function formatCount(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

const ESCAPE = 0x1b;
const DELETE = 0x7f;
const CSI_FINAL_START = 0x40;
const CSI_FINAL_END = 0x7e;
const SPACE = 0x20;

function isControl(code: number): boolean {
  return (code < SPACE && code !== 0x09 && code !== 0x0a) || code === DELETE;
}

export function stripControlCharacters(value: string | null): string | null {
  if (value === null) {
    return null;
  }

  let output = "";
  let index = 0;

  while (index < value.length) {
    const code = value.charCodeAt(index);

    if (code === ESCAPE) {
      index += 1;

      if (value[index] === "[") {
        index += 1;

        while (index < value.length) {
          const final = value.charCodeAt(index);

          index += 1;

          if (final >= CSI_FINAL_START && final <= CSI_FINAL_END) {
            break;
          }
        }
      }

      continue;
    }

    if (isControl(code)) {
      index += 1;

      continue;
    }

    output += value[index];
    index += 1;
  }

  const trimmed = output.trim();

  return trimmed.length ? trimmed : null;
}
