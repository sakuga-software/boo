// What a person reads before a merge: the description, the recordings and the changed files.

export interface MediaLink {
  kind: 'video' | 'image' | 'file';
  url: string;
  name: string;
}

export interface ReadFile {
  path: string;
  /** `added`, `removed`, `modified`, `renamed`…, as GitHub gives it. */
  status: string;
  additions: number;
  deletions: number;
  /** Null for a binary file, and for a file that GitHub or the relay finds too large. */
  patch: string | null;
  /** The patch is not complete. */
  cut: boolean;
}

/** The answer of `GET /pull` of the relay. */
export interface PullReading {
  repo: string;
  number: number;
  /** The head commit that the files belong to. A merge from this screen gives it to GitHub. */
  head: string;
  body: string;
  media: MediaLink[];
  files: ReadFile[];
  /** The pull request has more files than `files`. */
  moreFiles: boolean;
}

const KIND_OF_EXTENSION: Record<string, MediaLink['kind']> = {
  mp4: 'video',
  webm: 'video',
  mov: 'video',
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  gif: 'image',
  webp: 'image',
};
const ATTACHMENT = /^https:\/\/github\.com\/user-attachments\/(assets|files)\//;
// An SVG is a badge of a bot, so it is not in `KIND_OF_EXTENSION`.
const LINK = /https:\/\/[^\s"'<>()[\]\\]+/g;

function nameOf(url: URL): string {
  const file = url.pathname.slice(url.pathname.lastIndexOf('/') + 1).replace(/\.\w+$/, '');
  let name = file;
  try {
    name = decodeURIComponent(file);
  } catch {
    // The name keeps its escapes.
  }
  // The recordings of `/tfp` start with the pull request and the time: `pr12-20261230-203226-`.
  name = name
    .replace(/^pr\d+-\d{8}-\d{6}-/, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** The kind of an attachment of GitHub, which has no extension: from the tag or the mark before its link. */
function attachmentKind(before: string): MediaLink['kind'] {
  if (/<video[^>]*$/i.test(before)) return 'video';
  return /(<img[^>]*|!\[[^\]]*\]\()$/i.test(before) ? 'image' : 'file';
}

/** The recordings and the pictures that the texts link, each one once, in the order of the texts. */
export function mediaOf(texts: readonly string[]): MediaLink[] {
  const found = new Map<string, MediaLink>();
  for (const text of texts)
    for (const match of text.matchAll(LINK)) {
      const link = match[0].replace(/[.,;:!?*_`]+$/, '');
      if (found.has(link) || !URL.canParse(link)) continue;
      const url = new URL(link);
      const extension = /\.(\w+)$/.exec(url.pathname)?.[1]?.toLowerCase() ?? '';
      const known = Object.hasOwn(KIND_OF_EXTENSION, extension) ? KIND_OF_EXTENSION[extension] : undefined;
      if (known) found.set(link, { kind: known, url: link, name: nameOf(url) });
      else if (ATTACHMENT.test(link)) {
        const kind = attachmentKind(text.slice(Math.max(0, match.index - 200), match.index));
        const name = { video: 'Recording', image: 'Screenshot', file: 'File' }[kind];
        found.set(link, { kind, url: link, name });
      }
    }
  return [...found.values()];
}

/** A part of a description that a small screen can show with no Markdown engine. */
export interface Block {
  kind: 'heading' | 'text' | 'item' | 'code';
  text: string;
  /** The level of an item in its list: 0 for the first one. */
  depth?: number;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' };

/** The text of a line of Markdown, with no mark, no tag and no picture. */
function plain(line: string): string {
  // The code leaves the line first: its characters are not marks.
  const codes: string[] = [];
  return line
    .replace(/\0/g, '')
    .replace(/`([^`]+)`/g, (_, code: string) => `\0${codes.push(code) - 1}\0`)
    .replace(/!\[[^\]]{0,300}\]\([^)]{0,2000}\)/g, '')
    .replace(/\[([^\]]{0,300})\]\([^)]{0,2000}\)/g, '$1')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[\s(])[*_]([^*_\s][^*_]*)[*_](?=$|[\s).,;:!?])/g, '$1$2')
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name: string) => ENTITIES[name]!)
    .replace(/\0(\d+)\0/g, (_, index: string) => codes[Number(index)]!)
    .trim();
}

const BOXES: Record<string, string> = { ' ': '☐ ' };
const REVIEW = /<!-- sakuga-review:start -->([\s\S]*?)(?:<!-- sakuga-review:end -->|$)/g;
const CUBIC =
  /<!-- This is an auto-generated description by cubic[\s\S]*?(?:<!-- End of auto-generated description by cubic\.? -->|$)/g;

/** The description that the author wrote, as blocks: with no section of a bot, no folded part and no recording. */
export function blocksOf(body: string): Block[] {
  const text = body
    .replace(/\r\n?/g, '\n')
    .replace(REVIEW, '')
    .replace(CUBIC, '')
    .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/<details[\s\S]*?<\/details>/gi, '');
  const blocks: Block[] = [];
  let code: string[] | undefined;
  let open: Block | undefined;
  const add = (block: Block) => {
    if (block.text) blocks.push(block);
    open = block.text && block.kind !== 'heading' ? block : undefined;
  };
  for (const line of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) {
      if (code) add({ kind: 'code', text: code.join('\n') });
      open = undefined;
      code = code ? undefined : [];
      continue;
    }
    if (code) {
      code.push(line);
      continue;
    }
    const heading = /^\s{0,3}#{1,6}\s+(.*?)\s*#*$/.exec(line);
    const item = /^(\s*)(?:[-*+]|\d+[.)])\s+(?:\[( |x)\]\s+)?(.*)$/i.exec(line);
    if (!line.trim() || /^\s*([-*_]\s*){3,}$/.test(line)) open = undefined;
    else if (heading) add({ kind: 'heading', text: plain(heading[1]!) });
    else if (item) {
      const box = item[2] === undefined ? '' : (BOXES[item[2]] ?? '☑ ');
      const words = plain(item[3]!);
      add({ kind: 'item', text: words && box + words, depth: Math.min(3, Math.floor(item[1]!.length / 2)) });
    } else if (/^\s*\|/.test(line)) {
      // A table is too wide for a phone: each row is one line.
      if (/^[\s|:-]+$/.test(line)) continue;
      const cells = line
        .trim()
        .replace(/^\||\|$/g, '')
        .split(/(?<!\\)\|/);
      add({ kind: 'text', text: cells.map(plain).filter(Boolean).join(' · ') });
      open = undefined;
    } else {
      const words = plain(line.replace(/^\s*>\s?/, ''));
      if (open && words) open.text += ` ${words}`;
      else if (words) add({ kind: 'text', text: words });
    }
  }
  if (code?.length) add({ kind: 'code', text: code.join('\n') });
  // A heading with nothing under it was the title of a part that is not shown.
  return blocks.filter(
    (block, index) => block.kind !== 'heading' || (blocks[index + 1]?.kind ?? 'heading') !== 'heading',
  );
}

/** What Kentō says of the change in the description: the text under its score. */
export function reviewNote(body: string): string | undefined {
  const section = [...body.matchAll(REVIEW)].at(-1)?.[1];
  const text = section && /<\/h2>([\s\S]*?)(?=<h[1-6]|<details|$)/i.exec(section)?.[1];
  const words = text && text.split('\n').map(plain).filter(Boolean).join(' ');
  return words || undefined;
}
