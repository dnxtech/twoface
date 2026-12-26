// Everything from the dApp is written with textContent only: it is hostile text.
const TEXT = {
  targeted: ['Blocked: this code was sent only to you', 'An anonymous visitor gets different code. Do not sign anything on this site.'],
  unpublished: ['Held: unreleased code', 'Everyone gets this code, but the publisher never released it.'],
  unconfirmed: ['Held: could not confirm this code', 'Allow it only if you understand what the code below does.'],
};
const tabId = Number(new URLSearchParams(location.search).get('tab'));
const key = `tab${tabId}`;
const data = (await chrome.storage.session.get(key))[key];
const add = (parent, tag, text) => {
  const element = parent.appendChild(document.createElement(tag));
  element.textContent = text;
  return element;
};

if (data) {
  const [title, summary] = TEXT[data.state] ?? ['No problem found', ''];
  document.getElementById('title').textContent = title;
  document.getElementById('summary').textContent = `${data.pageUrl}: ${summary}`;
  const list = document.getElementById('findings');
  // "unpublished" code is identical for the stranger, so it must be listed too
  const hidden = data.state === 'unpublished' ? ['published'] : ['published', 'same'];
  for (const finding of data.findings.filter((f) => !hidden.includes(f.state))) {
    add(list, 'h3', finding.url || 'code built at run time');
    add(list, 'p', finding.why);
    if (finding.changed) add(list, 'pre', finding.changed);
  }
  document.getElementById('allow').hidden = data.state === 'targeted';
}

const act = (type) => async () => {
  await chrome.runtime.sendMessage({ type, tabId });
  window.close();
};
document.getElementById('dismiss').onclick = act('dismiss');
document.getElementById('allow').onclick = act('override');
