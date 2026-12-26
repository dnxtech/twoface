for (const id of ['arm', 'disarm']) {
  document.getElementById(id).onclick = async () => {
    await fetch(`/${id}`, { method: 'POST' });
    location.reload();
  };
}
