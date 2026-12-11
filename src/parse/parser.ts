import { MediaTags, ParsedKind, ParsedMedia } from '../types';

export const VIDEO_EXTENSIONS = new Set([
  'mkv', 'mp4', 'm4v', 'avi', 'mov', 'ts', 'm2ts', 'webm', 'wmv', 'flv', 'mpg', 'mpeg',
]);

export const SUBTITLE_EXTENSIONS = new Set(['srt', 'ass', 'ssa', 'vtt', 'sub']);

const SKIP_FOLDER_REGEX = /^(samples?|extras?|featurettes?|trailers?|behind\s*the\s*scenes?|music|soundtracks?|ost|bonus|deleted\s*scenes?)$/i;
const SKIP_FILE_REGEX = /\b(ncop\d*|nced\d*|creditless|sample|4-koma|trailer|teaser)\b/i;

const CONTAINER_CATEGORY_FOLDERS = new Set([
  'movies', 'movie', 'films', 'film', 'animated', 'franchise', 'horror', 'indian', 'international',
  'hollywood', 'japanese', 'korean', 'bollywood', 'documentary', 'documentaries',
  'anime', 'animes', 'series', 'tv', 'tv shows', 'shows', 'sitcoms', 'sitcom', 'dramas',
  'movies/tv', 'media',
]);

export function getExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  if (idx === -1) return '';
  return filename.slice(idx + 1).toLowerCase();
}

export function isVideoFile(filename: string): boolean {
  return VIDEO_EXTENSIONS.has(getExtension(filename));
}

export function isSubtitleFile(filename: string): boolean {
  return SUBTITLE_EXTENSIONS.has(getExtension(filename));
}

export function shouldSkipFolder(folderName: string): boolean {
  const cleaned = stripEmojis(folderName).replace(/^\[Shortcut\]\s*/i, '').trim();
  if (!cleaned) return false;
  if (/\(not traversed\)/i.test(cleaned)) return true;
  return SKIP_FOLDER_REGEX.test(cleaned);
}

export function shouldSkipFile(filename: string): boolean {
  return SKIP_FILE_REGEX.test(filename);
}

export function stripEmojis(str: string): string {
  return str
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D\u20E3]/gu, '')
    .replace(/â¦/g, '...')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeTitle(raw: string): string {
  return stripEmojis(raw)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(the|a|an)\s+/, '');
}

export function extractTags(input: string): MediaTags {
  const tags: MediaTags = { audio: [] };

  // Resolution
  if (/\b(2160p|4k|uhd)\b/i.test(input)) tags.resolution = '4K';
  else if (/\b1440p\b/i.test(input)) tags.resolution = '1440p';
  else if (/\b1080p\b/i.test(input)) tags.resolution = '1080p';
  else if (/\b720p\b/i.test(input)) tags.resolution = '720p';
  else if (/\b(480p|576p|sd)\b/i.test(input)) tags.resolution = 'SD';

  // Source
  if (/\bremux\b/i.test(input)) tags.source = 'REMUX';
  else if (/\b(blu-?ray|bdrip|brrip|\bbd\b)\b/i.test(input)) tags.source = 'BluRay';
  else if (/\bweb-?dl\b/i.test(input)) tags.source = 'WEB-DL';
  else if (/\bwebrip\b/i.test(input)) tags.source = 'WEBRip';
  else if (/\bhdtv\b/i.test(input)) tags.source = 'HDTV';
  else if (/\bdvdrip\b/i.test(input)) tags.source = 'DVDRip';

  // Video codec
  const is10bit = /\b10-?bit\b/i.test(input);
  if (/\b(hevc|x265|h\.?265)\b/i.test(input)) tags.video = is10bit ? 'HEVC 10bit' : 'HEVC';
  else if (/\bav1\b/i.test(input)) tags.video = is10bit ? 'AV1 10bit' : 'AV1';
  else if (/\b(avc|x264|h\.?264)\b/i.test(input)) tags.video = 'H.264';
  else if (is10bit) tags.video = '10bit';

  // Audio codecs (can have multiple)
  const audioSet = new Set<string>();
  if (/dts-?hd[\s.]*ma/i.test(input)) audioSet.add('DTS-HD MA');
  else if (/dts-?hd/i.test(input)) audioSet.add('DTS-HD');
  if (/dts[:\-\s]*x\b/i.test(input)) audioSet.add('DTS:X');
  if (/truehd[\s.]*atmos/i.test(input)) audioSet.add('TrueHD Atmos');
  else if (/\btruehd\b/i.test(input)) audioSet.add('TrueHD');
  if (/\batmos\b/i.test(input) && !audioSet.has('TrueHD Atmos')) audioSet.add('Atmos');
  if (/\bdts\b/i.test(input) && !audioSet.has('DTS-HD MA') && !audioSet.has('DTS-HD') && !audioSet.has('DTS:X')) {
    audioSet.add('DTS');
  }
  if (/\b(ddp|dd\+|eac-?3)\b/i.test(input)) audioSet.add('DDP');
  else if (/\b(dd|ac-?3)\s*[257]\.?[01]\b/i.test(input) || /\bac-?3\b/i.test(input)) audioSet.add('DD');
  if (/\bflac\b/i.test(input)) audioSet.add('FLAC');
  if (/\bopus\b/i.test(input)) audioSet.add('Opus');
  if (/\baac\b/i.test(input)) audioSet.add('AAC');
  if (/\blpcm\b/i.test(input)) audioSet.add('LPCM');
  tags.audio = Array.from(audioSet);

  // HDR
  const hasDV = /\b(dv|dovi|dolby[\s.]*vision)\b/i.test(input);
  const hasHDR10Plus = /\bhdr10(\+|plus|p)\b/i.test(input);
  const hasHDR10 = /\bhdr10\b/i.test(input);
  const hasHDR = /\bhdr\b/i.test(input);
  const hasHLG = /\bhlg\b/i.test(input);
  if (hasDV && hasHDR10Plus) tags.hdr = 'DV · HDR10+';
  else if (hasDV && (hasHDR10 || hasHDR)) tags.hdr = 'DV · HDR10';
  else if (hasDV) tags.hdr = 'Dolby Vision';
  else if (hasHDR10Plus) tags.hdr = 'HDR10+';
  else if (hasHDR10) tags.hdr = 'HDR10';
  else if (hasHLG) tags.hdr = 'HLG';
  else if (hasHDR) tags.hdr = 'HDR';

  return tags;
}

function extractReleaseGroup(stem: string): string | undefined {
  const leadBracket = stem.match(/^(?:Copy of\s+)?\[([^\]]{2,24})\]/i);
  if (leadBracket && !/^(Part|E\d|Season|S\d|BD|1080p|2160p)/i.test(leadBracket[1])) {
    return leadBracket[1].trim();
  }
  const tildeGroup = stem.match(/~\s*([A-Za-z0-9._-]{2,24})(?:\s*\[[^\]]*\])?$/);
  if (tildeGroup) return tildeGroup[1].trim();
  const dashGroup = stem.match(/-([A-Za-z0-9]{2,20})(?:\.[a-z]{2,4})?$/);
  if (dashGroup && !/^(1080p|2160p|720p|x264|x265|hevc|avc|bit|dl|ray)$/i.test(dashGroup[1])) {
    return dashGroup[1].trim();
  }
  return undefined;
}

function classifyFromPath(segments: string[]): ParsedKind | null {
  for (const seg of segments.slice(0, 2)) {
    const clean = stripEmojis(seg).toLowerCase();
    if (/^(movies?|films?)$/.test(clean)) return 'movie';
    if (/^animes?$/.test(clean)) return 'anime';
    if (/^(series|tv|tv\s*shows?|shows?|series\/tv\s*shows?|sitcoms?)$/.test(clean)) return 'tv';
  }
  return null;
}

function isSeasonOrBatchFolder(name: string): boolean {
  const c = stripEmojis(name).trim();
  return (
    /^(?:season|s)\s*\d+/i.test(c) ||
    /^\[Part\s*\d+\]/i.test(c) ||
    /^\(Part/i.test(c) ||
    /\bS\d{1,2}\b.*\b(1080p|2160p|720p|WEB-DL|BluRay)\b/i.test(c) ||
    /^specials?$/i.test(c) ||
    /^ovas?$/i.test(c)
  );
}

function extractSeasonFromFolders(folders: string[]): number | undefined {
  for (let i = folders.length - 1; i >= 0; i--) {
    const clean = stripEmojis(folders[i]);
    const m = clean.match(/\b(?:season|s)\s*0?(\d{1,2})\b/i);
    if (m) return parseInt(m[1], 10);
    const ord = clean.match(/\b(\d)(?:st|nd|rd|th)\s+season\b/i);
    if (ord) return parseInt(ord[1], 10);
  }
  return undefined;
}

function getBestShowFolder(folders: string[]): string | undefined {
  // Walk backwards from immediate parent to root, skipping season/batch folders and top-level categories.
  for (let i = folders.length - 1; i >= 0; i--) {
    const clean = stripEmojis(folders[i]).replace(/^\[Shortcut\]\s*/i, '').trim();
    if (!clean) continue;
    const lower = clean.toLowerCase();
    if (CONTAINER_CATEGORY_FOLDERS.has(lower)) continue;
    if (isSeasonOrBatchFolder(clean)) continue;
    // Strip trailing season marker like "Sonny Boy S01"
    const stripped = clean
      .replace(/\s*\bS\d{1,2}\b\s*$/i, '')
      .replace(/\s*\bSeason\s*\d{1,2}\b\s*$/i, '')
      .replace(/\s+Trilogy\s*$/i, '')
      .trim();
    if (stripped) return stripped;
  }
  return undefined;
}

function cleanTitleCandidate(raw: string): string {
  let s = stripEmojis(raw);
  // Strip leading "Copy of "
  s = s.replace(/^Copy of\s+/i, '');
  // Strip leading franchise index like "1) ", "7.0) ", "7.5)"
  s = s.replace(/^\d+(?:\.\d+)?\)\s*/, '');
  // Strip leading [SubGroup] tags
  while (/^\[[^\]]+\]\s*/.test(s)) {
    s = s.replace(/^\[[^\]]+\]\s*/, '');
  }
  // Strip bracketed hashes & metadata
  s = s.replace(/\[[0-9A-Fa-f]{8}\]/g, ' ');
  s = s.replace(/\[(?:THEATRICAL CUT|EXTENDED|UNRATED|DC|REPACK|DUAL AUDIO|MULTI AUDIO)[^\]]*\]/gi, ' ');
  // Replace dots and underscores unless part of an acronym like N.H.K.
  s = s.replace(/_/g, ' ');
  s = s.replace(/(?<![A-Z])\.(?![A-Z]\.)/g, ' ');
  // Cut at quality/source/codec tokens
  const cutMatch = s.match(
    /\b(2160p|1440p|1080p|720p|480p|4k|uhd|hdr10\+|hdr10p|hdr10|hdr|sdr|dovi|dv|blu-?ray|bdrip|brrip|remux|web-?dl|webrip|hdtv|dvdrip|x265|x264|h\s*265|h\s*264|hevc|avc|av1|10bit|10-bit|repack|hybrid|extended|imax|colorized|multi\s*audio|dual\s*audio|org\s+nf|hindi|english|japanese|french|superfan\s+episodes)\b/i
  );
  if (cutMatch && cutMatch.index !== undefined && cutMatch.index > 0) {
    s = s.slice(0, cutMatch.index);
  }
  // Remove trailing punctuation, dashes, empty parens
  s = s
    .replace(/\(\s*\)/g, '')
    .replace(/\[\s*\]/g, '')
    .replace(/[\s\-–—:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return s;
}

function extractYearFromString(s: string): { year?: number; index?: number } {
  // Prefer parenthesized year like (2019)
  const parenMatch = s.match(/\(((?:19|20)\d{2})\)/);
  if (parenMatch && parenMatch.index !== undefined) {
    const y = parseInt(parenMatch[1], 10);
    if (y >= 1920 && y <= 2030) {
      return { year: y, index: parenMatch.index };
    }
  }
  // Otherwise standalone 4-digit year not at position 0 (avoid cutting "2001 A Space Odyssey" or "1917")
  const regex = /(?:^|[\s._-])((?:19|20)\d{2})(?=[\s._\-)]|$)/g;
  let match: RegExpExecArray | null;
  let best: { year: number; index: number } | undefined;
  while ((match = regex.exec(s)) !== null) {
    const y = parseInt(match[1], 10);
    const pos = match.index + (match[0].length - match[1].length);
    if (y >= 1920 && y <= 2030 && pos > 0) {
      best = { year: y, index: pos };
      break;
    }
  }
  return best || {};
}

export function parseMediaFile(relativePath: string, fileName: string): ParsedMedia {
  const parts = relativePath.split('/').filter(Boolean);
  // parts includes filename at the end if passed together; separate folders cleanly
  const folders = parts.length > 0 && parts[parts.length - 1] === fileName ? parts.slice(0, -1) : parts;
  const ext = getExtension(fileName);
  const stem = ext ? fileName.slice(0, -(ext.length + 1)) : fileName;

  // Handle multi-part movie files stored inside a `.mkv` folder (e.g. LOTR `1_video_part_01.mkv`)
  const partMatch = stem.match(/(?:^|[_\s.-])(?:video[_\s.-]*)?part[_\s.-]*0?(\d{1,2})$/i);
  const isGenericFile =
    Boolean(partMatch) ||
    /^(your_file_name|video|movie|film|file|disc\d*|cd\d*)$/i.test(stem.trim());

  const effectiveSource =
    isGenericFile && folders.length > 0
      ? folders[folders.length - 1].replace(/\.(mkv|mp4|avi)$/i, '')
      : stem;

  const combinedForTags = `${folders.slice(-2).join(' ')} ${fileName}`;
  const tags = extractTags(combinedForTags);
  const group = extractReleaseGroup(stem) || extractReleaseGroup(effectiveSource);

  let kind: ParsedKind = classifyFromPath(folders) || 'unclassified';

  // Work on cleaned working string
  const strippedStem = stripEmojis(effectiveSource)
    .replace(/^Copy of\s+/i, '')
    .replace(/^\d+(?:\.\d+)?\)\s*/, '');

  const cleanedLead = strippedStem.replace(/^(?:\[[^\]]+\]\s*)+/, '');

  let season: number | undefined;
  let episode: number | undefined;
  let episodeEnd: number | undefined;
  let absoluteEpisode: number | undefined;
  let isSpecial = false;
  let titleRaw = '';
  let year: number | undefined;
  let confidence = 0.85;

  // Check specials / OVA markers
  if (/\b(ova|oad|special|sp\d*)\b/i.test(cleanedLead)) {
    isSpecial = true;
  }

  // 1. SxxExx (with optional multi-episode E01-E02 or E01E02)
  const sxeMatch = cleanedLead.match(/\bS0?(\d{1,2})[\s._-]*E0?(\d{1,3})(?:[\s._-]*-?[\s._-]*E?0?(\d{1,3}))?\b/i);
  // 2. 1x05
  const xMatch = !sxeMatch ? cleanedLead.match(/\b(\d{1,2})x(\d{2,3})\b/i) : null;
  // 3. Anime / dashed numbering: "Title - 05" or "Title 05 - Episode Name" or "Title 01"
  const dashEpMatch =
    !sxeMatch && !xMatch
      ? cleanedLead.match(/^(.+?)\s+-\s+(\d{1,4})(?:v\d)?(?:\s|$|\[|\()/i)
      : null;
  const spaceNumDashMatch =
    !sxeMatch && !xMatch && !dashEpMatch
      ? cleanedLead.match(/^(.+?)\s+(\d{2,3})(?:v\d)?\s+-\s+/i)
      : null;
  const trailingEpMatch =
    !sxeMatch && !xMatch && !dashEpMatch && !spaceNumDashMatch && (kind === 'anime' || kind === 'tv')
      ? cleanedLead.match(/^(.+?)\s+(\d{2,3})(?:v\d)?(?:\s*$|\s*\[)/)
      : null;
  const epWordMatch =
    !sxeMatch && !xMatch && !dashEpMatch && !spaceNumDashMatch && !trailingEpMatch
      ? cleanedLead.match(/\b(?:Episode|Ep\.?)\s*0?(\d{1,4})\b/i)
      : null;

  if (sxeMatch && sxeMatch.index !== undefined) {
    season = parseInt(sxeMatch[1], 10);
    episode = parseInt(sxeMatch[2], 10);
    if (sxeMatch[3]) {
      const end = parseInt(sxeMatch[3], 10);
      if (end > episode && end <= episode + 10) episodeEnd = end;
    }
    if (kind === 'unclassified') kind = 'tv';
    titleRaw = cleanedLead.slice(0, sxeMatch.index);
  } else if (xMatch && xMatch.index !== undefined) {
    season = parseInt(xMatch[1], 10);
    episode = parseInt(xMatch[2], 10);
    if (kind === 'unclassified') kind = 'tv';
    titleRaw = cleanedLead.slice(0, xMatch.index);
  } else if (dashEpMatch) {
    const epNum = parseInt(dashEpMatch[2], 10);
    season = extractSeasonFromFolders(folders) ?? 1;
    if (epNum > 60 && kind === 'anime') {
      absoluteEpisode = epNum;
      episode = epNum;
    } else {
      episode = epNum;
    }
    if (kind === 'unclassified') kind = 'anime';
    titleRaw = dashEpMatch[1];
  } else if (spaceNumDashMatch) {
    const epNum = parseInt(spaceNumDashMatch[2], 10);
    season = extractSeasonFromFolders(folders) ?? 1;
    episode = epNum;
    if (kind === 'unclassified') kind = 'anime';
    titleRaw = spaceNumDashMatch[1];
  } else if (trailingEpMatch) {
    const epNum = parseInt(trailingEpMatch[2], 10);
    // Avoid mistaking years (1900-2099) for episodes
    if (epNum < 1900) {
      season = extractSeasonFromFolders(folders) ?? 1;
      episode = epNum;
      titleRaw = trailingEpMatch[1];
    }
  } else if (epWordMatch && epWordMatch.index !== undefined) {
    season = extractSeasonFromFolders(folders) ?? 1;
    episode = parseInt(epWordMatch[1], 10);
    if (kind === 'unclassified') kind = 'tv';
    titleRaw = cleanedLead.slice(0, epWordMatch.index);
  }

  // Extract year
  const yearInfo = extractYearFromString(titleRaw || cleanedLead);
  if (yearInfo.year) {
    year = yearInfo.year;
    if (titleRaw && yearInfo.index !== undefined && titleRaw.includes(String(year))) {
      titleRaw = titleRaw.slice(0, titleRaw.indexOf(String(year))).replace(/\(\s*$/, '');
    } else if (!titleRaw && yearInfo.index !== undefined) {
      titleRaw = cleanedLead.slice(0, yearInfo.index).replace(/\(\s*$/, '');
    }
  } else if (!titleRaw) {
    titleRaw = cleanedLead;
  }

  let title = cleanTitleCandidate(titleRaw);

  // Clean franchise movie numeric suffix like "The Lord of the Rings 1 - The Fellowship of the Ring"
  title = title.replace(/^(The Lord of the Rings)\s+\d+\s*-\s*/i, '$1: ');

  // Remove alternate romanized title in parens like "Godzilla Minus One (Gojira -1.0)"
  title = title.replace(/\s*\([^)]{2,30}\)\s*$/, '').trim();

  const folderTitle = getBestShowFolder(folders);

  // If filename had no title (e.g. `[Prof] S01E01 - Night of the Murder.mkv` or `your_file_name.mkv`), use folder title
  if (!title || title.length < 2 || /^(s\d+e\d+|part\s*\d+|ova|special|ep\s*\d+)$/i.test(title)) {
    if (folderTitle) {
      title = cleanTitleCandidate(folderTitle);
      confidence = 0.8;
    } else {
      confidence = 0.3;
    }
  }

  // Classify remaining unclassified files
  if (kind === 'unclassified') {
    if (year) {
      kind = 'movie';
    } else {
      confidence = 0.35;
    }
  }

  const isMovie =
    kind === 'movie' ||
    (season === undefined && episode === undefined && !isSpecial && (kind === 'anime' || Boolean(year)));

  if (isSpecial && season === undefined) {
    season = 0;
  }

  // Handle "The Office Superfan Episodes" -> "The Office"
  if (/^the office superfan/i.test(title)) {
    title = 'The Office';
  }

  return {
    kind,
    title: title || stem,
    normalizedTitle: normalizeTitle(title || stem),
    year,
    season,
    episode,
    episodeEnd,
    absoluteEpisode,
    isSpecial,
    isMovie,
    part: partMatch ? parseInt(partMatch[1], 10) : undefined,
    tags,
    group,
    confidence,
    fallbackFolderTitle: folderTitle ? cleanTitleCandidate(folderTitle) : undefined,
  };
}
