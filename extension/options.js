const token = document.getElementById('token');
const origins = document.getElementById('origins');
const status = document.getElementById('status');
const saved = await chrome.storage.local.get({ token: '', origins: [] });
token.value = saved.token;
origins.value = saved.origins.join('\n');

document.getElementById('save').onclick = async () => {
  try {
    const list = origins.value.split('\n').map((line) => line.trim()).filter(Boolean).map((line) => new URL(line).origin);
    await chrome.storage.local.set({ token: token.value.trim(), origins: list });
    origins.value = list.join('\n');
    status.textContent = 'Saved. Reload the protected tabs.';
  } catch {
    status.textContent = 'Each line must be a full address starting with https://';
  }
};
