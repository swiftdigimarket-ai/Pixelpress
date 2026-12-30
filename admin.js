const el = id => document.getElementById(id);
const ADMIN_EMAIL = 'makwana@gmail.com';
const REPLAY_BUCKET = 'screen-share-replays';
let supabase;
let currentUser;
let replayRequest = 0;

function isAdmin(user = currentUser) {
  return user?.app_metadata?.role === 'admin'
    && user.email?.toLowerCase() === ADMIN_EMAIL;
}

function setStatus(text) {
  el('adminStatus').textContent = text;
}

function replayLink(code) {
  const url = new URL('/', location.href);
  url.searchParams.set('replay', code);
  return url.toString();
}

function setSession(user) {
  currentUser = user || null;
  const admin = isAdmin();
  el('adminSignInForm').hidden = admin;
  el('adminWorkspace').hidden = !admin;
  el('adminAccount').textContent = admin ? `Signed in as ${currentUser.email}` : '';
  if (!admin) {
    replayRequest++;
    el('adminReplayList').replaceChildren();
    setStatus('');
  }
}

async function ensureSupabase() {
  if (supabase) return supabase;
  const response = await fetch('/api/share-config', {cache:'no-store'});
  let config;
  try { config = await response.json(); }
  catch { throw Error('Admin service configuration is unavailable.'); }
  if (!response.ok) throw Error(config.error || 'Admin service configuration is unavailable.');
  if (!config.url || !config.anonKey) throw Error('Admin service configuration is incomplete.');
  const {createClient} = await import('https://esm.sh/@supabase/supabase-js@2');
  supabase = createClient(config.url, config.anonKey);
  return supabase;
}

function formatSize(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function createReplayRow(client, replay) {
  if (!/^[0-9a-f]{48}$/i.test(replay.replay_code)
    || replay.object_path !== `${replay.replay_code}.webm`) return null;

  const url = replayLink(replay.replay_code);
  const {data: {publicUrl: downloadUrl}} = client.storage
    .from(REPLAY_BUCKET)
    .getPublicUrl(replay.object_path, {download: true});
  const row = document.createElement('article');
  row.className = 'admin-replay-item';

  const heading = document.createElement('div');
  heading.className = 'admin-replay-heading';
  const title = document.createElement('h2');
  title.textContent = replay.title;
  const date = document.createElement('p');
  const createdAt = new Date(replay.created_at);
  date.textContent = Number.isNaN(createdAt.getTime())
    ? 'Date unavailable'
    : createdAt.toLocaleString();
  heading.append(title, date);

  const replayUrl = document.createElement('input');
  replayUrl.className = 'admin-replay-url';
  replayUrl.type = 'url';
  replayUrl.readOnly = true;
  replayUrl.value = url;
  replayUrl.setAttribute('aria-label', `Replay link for ${replay.title}`);

  const downloadUrlInput = document.createElement('input');
  downloadUrlInput.className = 'admin-replay-url';
  downloadUrlInput.type = 'url';
  downloadUrlInput.readOnly = true;
  downloadUrlInput.value = downloadUrl;
  downloadUrlInput.setAttribute('aria-label', `Download link for ${replay.title}`);

  const downloadLink = document.createElement('label');
  downloadLink.className = 'admin-download-link';
  downloadLink.append('Direct download link', downloadUrlInput);

  const size = document.createElement('p');
  size.className = 'admin-replay-size';
  size.textContent = formatSize(replay.size_bytes);

  const actions = document.createElement('div');
  actions.className = 'admin-replay-actions';

  const copy = document.createElement('button');
  copy.type = 'button';
  copy.textContent = 'Copy link';
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setStatus('Replay link copied.');
    } catch {
      replayUrl.focus();
      replayUrl.select();
      setStatus('Could not copy automatically. The link is selected; copy it manually.');
    }
  };

  const copyDownload = document.createElement('button');
  copyDownload.type = 'button';
  copyDownload.textContent = 'Copy download link';
  copyDownload.onclick = async () => {
    try {
      await navigator.clipboard.writeText(downloadUrl);
      setStatus('Download link copied.');
    } catch {
      downloadUrlInput.focus();
      downloadUrlInput.select();
      setStatus('Could not copy automatically. The download link is selected; copy it manually.');
    }
  };

  const download = document.createElement('button');
  download.type = 'button';
  download.textContent = 'Download video';
  download.onclick = async () => {
    download.disabled = true;
    setStatus('Preparing video download…');
    try {
      const {data, error} = await client.storage.from(REPLAY_BUCKET).download(replay.object_path);
      if (error) throw error;
      const downloadUrl = URL.createObjectURL(data);
      const anchor = document.createElement('a');
      anchor.href = downloadUrl;
      anchor.download = `pixelpress-meeting-${replay.replay_code}.webm`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
      setStatus('Video download started.');
    } catch (error) {
      setStatus(`Could not download this replay: ${error.message}`);
    } finally {
      download.disabled = false;
    }
  };

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'admin-delete-button';
  remove.textContent = 'Delete';
  remove.onclick = async () => {
    if (!window.confirm('Delete this recording permanently?')) return;
    remove.disabled = true;
    setStatus('Deleting replay…');
    try {
      const {error: storageError} = await client.storage.from(REPLAY_BUCKET).remove([replay.object_path]);
      if (storageError) throw storageError;
      const {error: deleteError} = await client.rpc('delete_screen_share_replay', {
        p_replay_code: replay.replay_code
      });
      if (deleteError) throw Error(`Video file deleted, but its library entry could not be removed: ${deleteError.message}`);
      setStatus('Replay deleted.');
      await loadReplays();
    } catch (error) {
      setStatus(`Could not delete this replay: ${error.message}`);
      remove.disabled = false;
    }
  };

  const open = document.createElement('a');
  open.href = url;
  open.target = '_blank';
  open.rel = 'noopener noreferrer';
  open.className = 'admin-open-replay';
  open.textContent = 'Open replay';

  actions.append(open, copy, copyDownload, download, remove);
  row.append(heading, replayUrl, downloadLink, size, actions);
  return row;
}

async function loadReplays() {
  if (!isAdmin()) return;
  const request = ++replayRequest;
  const list = el('adminReplayList');
  list.replaceChildren();
  setStatus('Loading saved replays…');
  try {
    const client = await ensureSupabase();
    const {data, error} = await client.rpc('list_screen_share_replays');
    if (error) throw error;
    if (request !== replayRequest || !isAdmin()) return;
    const rows = (data || []).map(replay => createReplayRow(client, replay)).filter(Boolean);
    if (!rows.length) {
      const empty = document.createElement('p');
      empty.className = 'admin-empty-state';
      empty.textContent = 'No saved meeting replays yet.';
      list.append(empty);
    } else {
      list.append(...rows);
    }
    setStatus(`${rows.length} saved replay${rows.length === 1 ? '' : 's'}.`);
  } catch (error) {
    if (request === replayRequest && isAdmin()) {
      setStatus(`Could not load saved replays: ${error.message}`);
    }
  }
}

el('adminSignInForm').addEventListener('submit', async event => {
  event.preventDefault();
  const button = el('adminSignInForm').querySelector('button[type="submit"]');
  button.disabled = true;
  setStatus('Signing in…');
  try {
    const client = await ensureSupabase();
    const {data, error} = await client.auth.signInWithPassword({
      email: el('adminEmail').value.trim(),
      password: el('adminPassword').value
    });
    if (error) throw error;
    if (!isAdmin(data.user)) {
      const {error: signOutError} = await client.auth.signOut();
      if (signOutError) throw signOutError;
      setSession(null);
      throw Error('This account is not authorized to manage replays.');
    }
    setSession(data.user);
    el('adminSignInForm').reset();
    await loadReplays();
  } catch (error) {
    setStatus(error.message || 'Could not sign in to the admin panel.');
  } finally {
    button.disabled = false;
  }
});

el('adminRefresh').addEventListener('click', async () => {
  const button = el('adminRefresh');
  button.disabled = true;
  try { await loadReplays(); }
  finally { button.disabled = false; }
});

el('adminSignOut').addEventListener('click', async () => {
  const button = el('adminSignOut');
  button.disabled = true;
  try {
    const client = await ensureSupabase();
    const {error} = await client.auth.signOut();
    if (error) throw error;
    setSession(null);
    setStatus('Signed out.');
  } catch (error) {
    setStatus(`Could not sign out: ${error.message}`);
  } finally {
    button.disabled = false;
  }
});

async function initialize() {
  el('adminSignInForm').hidden = true;
  setStatus('Checking admin access…');
  try {
    const client = await ensureSupabase();
    const {data, error} = await client.auth.getSession();
    if (error) throw error;
    setSession(data.session?.user || null);
    client.auth.onAuthStateChange((_event, session) => {
      const previousUserId = currentUser?.id;
      setSession(session?.user || null);
      if (isAdmin() && previousUserId !== currentUser.id) {
        setTimeout(() => loadReplays(), 0);
      }
    });
    if (isAdmin()) await loadReplays();
    else setStatus('');
  } catch (error) {
    el('adminSignInForm').hidden = false;
    setStatus(`Admin service unavailable: ${error.message}`);
  }
}

initialize();
