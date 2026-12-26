import { createCapture } from './capture.js';

const API = 'http://127.0.0.1:8787/v1';
const tabs = new Map();
const settings = () => chrome.storage.local.get({ token: '', origins: [] });

async function isProtected(url) {
  try {
    return (await settings()).origins.includes(new URL(url).origin);
  } catch {
    return false;
  }
}

async function api(path, body) {
  const { token } = await settings();
  const response = await fetch(`${API}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-twoface-token': token },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`companion answered HTTP ${response.status}`);
  return response.json();
}

function watch(tabId) {
  let entry = tabs.get(tabId);
  if (entry) return entry;
  const target = { tabId };
  const capture = createCapture((method, params) => chrome.debugger.sendCommand(target, method, params));
  entry = { capture, ready: chrome.debugger.attach(target, '1.3').then(() => capture.start()) };
  entry.ready.catch(() => tabs.delete(tabId));
  tabs.set(tabId, entry);
  return entry;
}

async function unwatch(tabId) {
  if (!tabs.delete(tabId)) return;
  await chrome.debugger.detach({ tabId }).catch(() => {});
  await api('/close', { tabId }).catch(() => {});
}

function badge(tabId, state) {
  const text = { match: 'OK', targeted: 'STOP', unpublished: '!', unconfirmed: '?' }[state] ?? '';
  chrome.action.setBadgeText({ tabId, text }).catch(() => {});
  chrome.action.setBadgeBackgroundColor({ tabId, color: state === 'match' ? '#1a7f37' : '#b42318' }).catch(() => {});
}

const reviewPage = (tabId) => chrome.runtime.getURL(`blocked.html?tab=${tabId}`);

async function check(tabId) {
  const entry = watch(tabId);
  await entry.ready;
  const snapshot = await entry.capture.snapshot();
  if (!snapshot.complete && (entry.reloading || !entry.reloaded)) {
    // the debugger arrived after the page began to run: load it again, once, with the debugger already watching
    if (!entry.reloading) {
      entry.reloading = entry.reloaded = true;
      await chrome.tabs.reload(tabId);
    }
    return { state: 'reloading', held: true, findings: [] };
  }
  if (snapshot.complete) entry.reloaded = false;
  // an incomplete list must never pass as a match, so send none of it: the companion answers "unconfirmed"
  const result = await api('/check', { tabId, pageUrl: snapshot.pageUrl, scripts: snapshot.complete ? snapshot.scripts : [] });
  await chrome.storage.session.set({ [`tab${tabId}`]: { pageUrl: snapshot.pageUrl, ...result } });
  badge(tabId, result.state);
  if (result.state === 'targeted') await chrome.tabs.update(tabId, { url: reviewPage(tabId) });
  return result;
}

async function ask(sender) {
  if (!sender.tab || !(await isProtected(sender.tab.url))) return { ok: true };
  try {
    const result = await check(sender.tab.id);
    if (!result.held) return { ok: true };
    if (result.state === 'reloading') return { ok: false, why: 'reloading this page to see all of its code; try again' };
    if (result.state !== 'targeted') await chrome.tabs.create({ url: reviewPage(sender.tab.id) });
    return { ok: false, why: 'this site sent you code that could not be confirmed' };
  } catch (error) {
    return { ok: false, why: `no verdict (${error.message})` };
  }
}

chrome.debugger.onEvent.addListener((source, method, params) => tabs.get(source.tabId)?.capture.onEvent(method, params));
chrome.debugger.onDetach.addListener((source) => tabs.delete(source.tabId));

chrome.webNavigation.onBeforeNavigate.addListener(async ({ tabId, frameId, url }) => {
  if (frameId !== 0) return;
  if (await isProtected(url)) watch(tabId);
  else await unwatch(tabId);
});
chrome.webNavigation.onCompleted.addListener(async ({ tabId, frameId, url }) => {
  // check on load, so the verdict is usually ready before the first click
  if (frameId !== 0 || !(await isProtected(url))) return;
  const entry = tabs.get(tabId);
  if (entry) entry.reloading = false;
  check(tabId).catch(() => badge(tabId, 'unconfirmed'));
});
chrome.tabs.onRemoved.addListener((tabId) => unwatch(tabId));

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const fromOwnPage = sender.url?.startsWith(chrome.runtime.getURL(''));
  if (message.type === 'ask') ask(sender).then(reply);
  else if (fromOwnPage && (message.type === 'override' || message.type === 'dismiss')) {
    api(`/${message.type}`, { tabId: message.tabId }).then(reply, (error) => reply({ ok: false, why: error.message }));
  } else return false;
  return true;
});
