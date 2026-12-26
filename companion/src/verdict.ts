import { createHash } from 'node:crypto';

export type ScriptKind = 'external' | 'inline' | 'eval';
export type Script = { url: string; kind: ScriptKind; source: string; fromParser: boolean };
export type Hash = `0x${string}`;
export type Fetched = { status: number; body: string };
export type StrangerView =
  | { ok: false; reason: string }
  | { ok: true; srcs: Set<string>; inline: Set<Hash>; fetch: (url: string) => Promise<Fetched> };
export type FindingState = 'published' | 'same' | 'differs' | 'unknown';
export type Finding = { url: string; kind: ScriptKind; hash: Hash; state: FindingState; why: string; changed?: string };
export type PageState = 'match' | 'targeted' | 'unpublished' | 'unconfirmed';
export type Judgement = { state: PageState; findings: Finding[] };
export type JudgeDeps = {
  view: () => Promise<StrangerView>;
  /** null when no publisher is pinned for the origin */
  published: (hashes: Hash[]) => Promise<boolean[] | null>;
  /** (url, hash) pairs a stranger has already confirmed */
  seen: Set<string>;
};

export function normalise(source: string): string {
  return source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

export function hashSource(source: string): Hash {
  return `0x${createHash('sha256').update(normalise(source)).digest('hex')}`;
}

/** The part of `mine` that is not shared with `theirs` at either end. Works on minified one-line bundles. */
export function changedPart(mine: string, theirs: string, limit = 2000): string {
  const a = normalise(mine);
  const b = normalise(theirs);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  return a.slice(head, a.length - tail).slice(0, limit);
}

async function compare(script: Script, hash: Hash, view: StrangerView, seen: Set<string>): Promise<Finding> {
  const done = (state: FindingState, why: string, changed?: string): Finding => ({
    url: script.url,
    kind: script.kind,
    hash,
    state,
    why,
    ...(changed === undefined ? {} : { changed }),
  });
  if (!view.ok) return done('unknown', view.reason, script.source.slice(0, 2000));
  if (script.kind === 'eval') return done('unknown', 'code built at run time; a stranger cannot be asked for it', script.source.slice(0, 2000));
  if (script.kind === 'inline') {
    return view.inline.has(hash)
      ? done('same', 'the stranger has the same inline script')
      : done('differs', "inline script the stranger's page does not have", script.source.slice(0, 2000));
  }
  if (script.fromParser && !view.srcs.has(script.url)) {
    return done('differs', "your page loads this script; the stranger's page does not", script.source.slice(0, 2000));
  }
  const key = `${script.url} ${hash}`;
  if (seen.has(key)) return done('same', 'a stranger received these bytes earlier');
  let res: Fetched;
  try {
    res = await view.fetch(script.url);
  } catch (error) {
    return done('unknown', `stranger fetch failed: ${String(error)}`, script.source.slice(0, 2000));
  }
  if (res.status === 404 || res.status === 410) return done('differs', 'the stranger is told this script does not exist', script.source.slice(0, 2000));
  if (res.status !== 200) return done('unknown', `stranger got HTTP ${res.status}`, script.source.slice(0, 2000));
  if (hashSource(res.body) !== hash) return done('differs', 'same address, different bytes', changedPart(script.source, res.body));
  seen.add(key);
  return done('same', 'the stranger got identical bytes');
}

export async function judge(scripts: Script[], deps: JudgeDeps): Promise<Judgement> {
  // a wallet request comes from a script, so seeing none means the capture failed
  if (scripts.length === 0) {
    return { state: 'unconfirmed', findings: [{ url: '', kind: 'eval', hash: '0x', state: 'unknown', why: 'no scripts were captured' }] };
  }
  const hashes = scripts.map((s) => hashSource(s.source));
  const published = await deps.published(hashes);
  const releaseFinding = (i: number): Finding => ({
    url: scripts[i]!.url,
    kind: scripts[i]!.kind,
    hash: hashes[i]!,
    state: 'published',
    why: "in the publisher's release",
  });
  if (published && published.every(Boolean)) return { state: 'match', findings: hashes.map((_, i) => releaseFinding(i)) };

  const view = await deps.view();
  // in parallel: each mixnet fetch takes seconds
  const findings = await Promise.all(
    scripts.map((script, i) => (published?.[i] ? releaseFinding(i) : compare(script, hashes[i]!, view, deps.seen))),
  );

  let state: PageState = 'match';
  if (findings.some((f) => f.state === 'differs' && f.kind === 'external')) state = 'targeted';
  else if (!view.ok || findings.some((f) => f.state === 'differs' || f.state === 'unknown')) state = 'unconfirmed';
  else if (published && published.includes(false)) state = 'unpublished';
  return { state, findings };
}
