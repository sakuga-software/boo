export interface Opened {
  /** The tab of the block is the one under what is open. */
  isHere: boolean;
  /** The pull request in the sheet. It stays while another screen is over the sheet. */
  key: string | undefined;
  /** The person sees the block: nothing is over it, or only the small sheet. */
  isSeen: boolean;
}

/** What is open over the block after a change of the route. */
export function openedAt(before: Opened | undefined, path: string): Opened {
  if (path === '/') return { isHere: true, key: undefined, isSeen: true };
  const sheet = /^\/pull\/([^/]+)\/([^/]+)\/(\d+)$/.exec(path);
  if (/^\/(list|activity|settings)$/.test(path)) return { isHere: false, key: undefined, isSeen: false };
  const isHere = before?.isHere ?? true;
  if (!isHere) return { isHere, key: undefined, isSeen: false };
  // These screens come over the sheet: the person goes back to it.
  const isOverSheet = /^\/(read|checks|merge)\//.test(path);
  if (!sheet) return { isHere, key: isOverSheet ? before?.key : undefined, isSeen: false };
  const [, owner, repo, number] = sheet;
  return { isHere, key: `${owner}/${repo}#${number}`, isSeen: true };
}
