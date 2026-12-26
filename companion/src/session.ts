import type { Judgement, PageState } from './verdict.ts';

type Tab = { state: PageState | 'pending'; seq: number; code: string; approved: string };
export type Gate = { ok: true } | { ok: false; why: string };

/** Identifies the exact code a user would be approving. Never empty, so it never equals "nothing approved". */
function fingerprint(result: Judgement): string {
  const unreleased = result.findings.filter((f) => f.state !== 'published').map((f) => `${f.url} ${f.hash}`);
  return `${result.state}|${unreleased.sort().join('|')}`;
}

export function createSessions() {
  const tabs = new Map<number, Tab>();
  let waiters: (() => void)[] = [];
  const wake = () => {
    const due = waiters;
    waiters = [];
    due.forEach((f) => f());
  };
  const blocking = (): Gate | 'pending' => {
    const all = [...tabs.values()];
    if (all.some((t) => t.state === 'targeted')) return { ok: false, why: 'a protected tab was sent code that strangers do not get' };
    if (all.some((t) => t.state === 'pending')) return 'pending';
    if (all.some((t) => t.state !== 'match' && t.approved !== t.code)) return { ok: false, why: 'code in a protected tab is not confirmed' };
    return { ok: true };
  };

  return {
    async run(tabId: number, work: () => Promise<Judgement>): Promise<Judgement> {
      const previous = tabs.get(tabId);
      const seq = (previous?.seq ?? 0) + 1;
      tabs.set(tabId, {
        state: previous?.state === 'targeted' ? 'targeted' : 'pending',
        seq,
        code: previous?.code ?? '',
        approved: previous?.approved ?? '',
      });
      let result: Judgement;
      try {
        result = await work();
      } catch (error) {
        result = { state: 'unconfirmed', findings: [{ url: '', kind: 'eval', hash: '0x', state: 'unknown', why: `check failed: ${String(error)}` }] };
      }
      let tab = tabs.get(tabId);
      // a targeted result counts even if the tab was closed or a newer check has started
      if (result.state === 'targeted') {
        if (!tab) tabs.set(tabId, (tab = { state: 'targeted', seq, code: '', approved: '' }));
        tab.state = 'targeted';
      } else if (tab && tab.seq === seq && tab.state !== 'targeted') {
        tab.state = result.state;
        tab.code = fingerprint(result);
      }
      wake();
      return result;
    },
    /** True while this tab's wallet requests must wait or be refused. */
    held(tabId: number): boolean {
      const tab = tabs.get(tabId);
      return !!tab && (tab.state === 'targeted' || (tab.state !== 'match' && tab.approved !== tab.code));
    },
    override(tabId: number): boolean {
      const tab = tabs.get(tabId);
      if (!tab || (tab.state !== 'unconfirmed' && tab.state !== 'unpublished')) return false;
      tab.approved = tab.code;
      wake();
      return true;
    },
    /** The tab went away. A targeted verdict stays: the wallet may still hold a request from it. */
    close(tabId: number): void {
      if (tabs.get(tabId)?.state !== 'targeted') tabs.delete(tabId);
      wake();
    },
    dismiss(tabId: number): void {
      tabs.delete(tabId);
      wake();
    },
    async mayBroadcast(timeoutMs: number): Promise<Gate> {
      const end = Date.now() + timeoutMs;
      for (;;) {
        const now = blocking();
        if (now !== 'pending') return now;
        const left = end - Date.now();
        if (left <= 0) return { ok: false, why: 'the check is still running' };
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, left);
          waiters.push(() => {
            clearTimeout(timer);
            resolve();
          });
        });
      }
    },
  };
}

export type Sessions = ReturnType<typeof createSessions>;
