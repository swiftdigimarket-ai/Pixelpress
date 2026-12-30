const el = id => document.getElementById(id);
const dialog = el('shareDialog');
let peer, capture, connections = new Set(), calls = new Set(), active = false, isHost = false;
let library, voiceStream, voiceEnabled = false, sourceStreams = [];
let cameraStarting = false;
let supabase, supabaseLoad, currentUser, activeMeetingCode, adminFormOpen = false, replayMode = false;
let recorder, recordingFinished, recordingSavePromise, recordingChunks = [], recordingBytes = 0, recordingAudioContext, recordingAudioDestination;
let recordingAudioNodes = [], recordingAudioStreams = new Set(), resetPromise;
const participantProfiles = new Map();
let localGuestProfile = null;
const ADMIN_EMAIL = 'makwana@gmail.com';
const REPLAY_BUCKET = 'screen-share-replays';
function isAdmin(user = currentUser) {
  return user?.app_metadata?.role === 'admin' && user.email?.toLowerCase() === ADMIN_EMAIL;
}
async function ensureSupabase() {
  if (supabase) return supabase;
  if (!supabaseLoad) {
    supabaseLoad = (async () => {
      const response = await fetch('/api/share-config', {cache:'no-store'});
      let config;
      try { config = await response.json(); }
      catch { throw Error('Meeting service configuration is unavailable.'); }
      if (!response.ok) throw Error(config.error || 'Meeting service configuration is unavailable.');
      if (!config.url || !config.anonKey) throw Error('Meeting service configuration is incomplete.');
      const {createClient} = await import('https://esm.sh/@supabase/supabase-js@2');
      return createClient(config.url, config.anonKey);
    })();
  }
  try {
    supabase = await supabaseLoad;
    return supabase;
  } catch (err) {
    supabaseLoad = null;
    throw err;
  }
}
function updateAdminUi() {
  const admin = isAdmin();
  el('shareStart').hidden = !admin || active || replayMode;
  el('shareAdminToggle').hidden = admin || replayMode;
  el('shareAdminToggle').textContent = adminFormOpen ? 'Cancel admin sign in' : 'Admin sign in';
  el('shareAdminToggle').setAttribute('aria-expanded', String(adminFormOpen));
  el('shareAdminForm').hidden = admin || replayMode || !adminFormOpen;
  el('shareAdminLogout').hidden = !admin || replayMode;
  el('shareAdminLogout').disabled = active && isHost;
  el('shareDeviceScreen').hidden = !isHost;
  el('shareReplayPanel').hidden = !admin || replayMode;
}
async function initializeAdminAuth() {
  const client = await ensureSupabase();
  const {data, error} = await client.auth.getSession();
  if (error) throw error;
  currentUser = data.session?.user || null;
  updateAdminUi();
  if (isAdmin()) loadReplayLibrary().catch(err => message('Could not load saved replays: ' + err.message));
  client.auth.onAuthStateChange((_event, session) => {
    currentUser = session?.user || null;
    updateAdminUi();
    if (isAdmin()) loadReplayLibrary().catch(err => message('Could not load saved replays: ' + err.message));
  });
}
el('shareAdminToggle').onclick = () => {
  adminFormOpen = !adminFormOpen;
  updateAdminUi();
};
el('shareAdminForm').onsubmit = async event => {
  event.preventDefault();
  const button = el('shareAdminForm').querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const client = await ensureSupabase();
    const {data, error} = await client.auth.signInWithPassword({
      email: el('shareAdminEmail').value.trim(),
      password: el('shareAdminPassword').value
    });
    if (error) throw error;
    if (!isAdmin(data.user)) {
      const {error: signOutError} = await client.auth.signOut();
      if (signOutError) throw signOutError;
      currentUser = null;
      throw Error('This account is not authorized to host meetings.');
    }
    currentUser = data.user;
    adminFormOpen = false;
    el('shareAdminForm').reset();
    updateAdminUi();
    message('Admin signed in. You can now start a meeting.');
    loadReplayLibrary().catch(err => message('Admin signed in, but saved replays could not be loaded: ' + err.message));
  } catch (err) {
    message(err.message || 'Could not sign in as admin.');
  } finally {
    button.disabled = false;
  }
};
el('shareAdminLogout').onclick = async () => {
  if (active && isHost) return;
  try {
    const client = await ensureSupabase();
    const {error} = await client.auth.signOut();
    if (error) throw error;
    currentUser = null;
    updateAdminUi();
    el('shareReplayList').replaceChildren();
    message('Admin signed out.');
  } catch (err) {
    message(err.message || 'Could not sign out.');
  }
};
initializeAdminAuth().catch(err => message('Meeting service unavailable: ' + err.message));
function createMeetingCode() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
function meetingInviteLink(code) {
  const url = new URL(location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('share', code);
  return url.toString();
}
function replayLink(code) {
  const url = new URL(location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('replay', code);
  return url.toString();
}
async function loadReplayLibrary() {
  if (!isAdmin()) return;
  const client = await ensureSupabase();
  const {data, error} = await client.rpc('list_screen_share_replays');
  if (error) throw error;
  const list = el('shareReplayList');
  list.replaceChildren();
  for (const replay of data || []) {
    if (!/^[0-9a-f]{48}$/i.test(replay.replay_code)) continue;
    const row = document.createElement('div');
    row.className = 'share-replay-item';
    const link = document.createElement('a');
    link.href = replayLink(replay.replay_code);
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = `${replay.title} · ${new Date(replay.created_at).toLocaleString()}`;
    const controls = document.createElement('div');
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.textContent = 'Copy link';
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(link.href);
        message('Replay link copied. Anyone with this link can watch.');
      } catch (err) {
        message('Could not copy the replay link: ' + err.message);
      }
    };
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Delete';
    remove.onclick = async () => {
      if (!window.confirm('Delete this recording permanently?')) return;
      remove.disabled = true;
      try {
        const {error: storageError} = await client.storage.from(REPLAY_BUCKET).remove([replay.object_path]);
        if (storageError) throw storageError;
        const {error: deleteError} = await client.rpc('delete_screen_share_replay', {
          p_replay_code: replay.replay_code
        });
        if (deleteError) throw deleteError;
        await loadReplayLibrary();
        message('Replay deleted.');
      } catch (err) {
        remove.disabled = false;
        message('Could not delete the replay: ' + err.message);
      }
    };
    controls.append(copy, remove);
    row.append(link, controls);
    list.append(row);
  }
  if (!list.childElementCount) {
    const empty = document.createElement('p');
    empty.textContent = 'No saved meeting replays yet.';
    list.append(empty);
  }
}
el('shareCopyLatestReplay').onclick = async () => {
  try {
    await navigator.clipboard.writeText(el('shareLatestReplayLink').value);
    message('Replay link copied. Anyone with this link can watch.');
  } catch (err) {
    el('shareLatestReplayLink').focus();
    el('shareLatestReplayLink').select();
    message('Could not copy automatically. The replay link is selected; copy it manually.');
  }
};
async function openReplay(code) {
  replayMode = true;
  el('shareDescription').textContent = 'Watch the saved meeting video.';
  el('shareAdminToggle').hidden = true;
  el('shareAdminForm').hidden = true;
  el('shareAdminLogout').hidden = true;
  el('shareStart').hidden = true;
  el('shareJoinForm').hidden = true;
  el('shareReplayPanel').hidden = true;
  el('shareLive').hidden = true;
  el('shareReplayPlayer').hidden = false;
  el('shareTitle').textContent = 'Meeting Replay';
  el('shareReplayVideo').removeAttribute('src');
  if (!/^[0-9a-f]{48}$/i.test(code)) {
    message('This replay link is invalid.');
    return;
  }
  try {
    const client = await ensureSupabase();
    const {data} = client.storage.from(REPLAY_BUCKET).getPublicUrl(`${code.toLowerCase()}.webm`);
    el('shareReplayVideo').src = data.publicUrl;
    el('shareReplayVideo').onerror = () => message('This replay could not be loaded. It may have been deleted.');
    el('shareReplayVideo').load();
    message('');
  } catch (err) {
    message('Could not open this replay: ' + err.message);
  }
}
function loadPeer() {
  if (window.Peer) return Promise.resolve(window.Peer);
  if (!library) library = new Promise((resolve,reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.5/dist/peerjs.min.js';
    script.onload = () => window.Peer ? resolve(window.Peer) : reject(Error('PeerJS unavailable'));
    script.onerror = () => { library = null; script.remove(); reject(Error('Could not load meeting service.')); };
    document.head.append(script);
  });
  return library;
}
function message(text) { el('shareStatus').textContent = text; }
const videoTiles = new Map();
const videoLabels = new Map();
const videoBackdrops = new Map();
function refreshStageLayout() {
  const stage = el('shareStage');
  const cameras = [...videoTiles.values()].filter(video => video.dataset.kind === 'camera').length;
  stage.style.setProperty('--camera-count', Math.max(1, cameras));
  stage.classList.toggle('has-cameras', cameras > 0);
  [...videoTiles.entries()].filter(([, video]) => video.dataset.kind === 'camera').forEach(([key, video], index) => {
    video.style.setProperty('--camera-index', index);
    const label = videoLabels.get(key);
    label?.style.setProperty('--camera-index', index);
    label?.style.setProperty('--camera-count', Math.max(1, cameras));
    label?.style.setProperty('--camera-column', index % 2);
    label?.style.setProperty('--camera-row', Math.floor(index / 2));
  });
  stage.classList.toggle('has-screen', [...videoTiles.values()].some(video => video.dataset.kind === 'screen'));
  stage.classList.toggle('camera-pair', cameras > 1 && !stage.classList.contains('has-screen'));
  stage.classList.toggle('camera-grid', cameras >= 3 && !stage.classList.contains('has-screen'));
}
function showStream(stream, kind = 'camera', participantId = '') {
  const key = kind === 'camera' && participantId ? `camera:${participantId}` : stream.id;
  let video = videoTiles.get(key);
  if (!video) {
    video = document.createElement('video');
    video.autoplay = true; video.playsInline = true; video.muted = true;
    video.dataset.stream = stream.id;
    const label = document.createElement('span');
    label.className = 'share-video-name';
    if (kind === 'screen') {
      const backdrop = document.createElement('video');
      backdrop.className = 'share-screen-backdrop';
      backdrop.autoplay = true; backdrop.playsInline = true; backdrop.muted = true;
      backdrop.setAttribute('aria-hidden', 'true');
      backdrop.tabIndex = -1;
      backdrop.srcObject = stream;
      videoBackdrops.set(key, backdrop);
      el('shareStage').append(backdrop, video, label);
      backdrop.play().catch(() => {});
    } else {
      el('shareStage').append(video, label);
    }
    videoTiles.set(key, video);
    videoLabels.set(key, label);
  }
  video.dataset.kind = kind;
  if (kind === 'camera' && participantId) video.dataset.participant = participantId;
  const label = videoLabels.get(key);
  label.dataset.kind = kind;
  label.textContent = kind === 'screen'
    ? 'Host'
    : peer?.id === participantId
      ? (isHost ? 'Host' : `You · ${localGuestProfile?.name || 'Guest'}`)
      : participantProfiles.get(participantId)?.name || `Guest ${participantId.slice(0, 6)}`;
  video.srcObject = stream;
  refreshStageLayout();
  el('shareWaiting').hidden = true;
  video.play().catch(() => {});
  stream.getVideoTracks().forEach(track => track.addEventListener('ended', () => {
    if (video.srcObject !== stream) return;
    video.srcObject = null;
    video.remove(); videoTiles.delete(key);
    videoLabels.get(key)?.remove(); videoLabels.delete(key);
    const backdrop = videoBackdrops.get(key);
    if (backdrop) { backdrop.srcObject = null; backdrop.remove(); videoBackdrops.delete(key); }
    refreshStageLayout();
    el('shareWaiting').hidden = videoTiles.size > 0;
  }, {once:true}));
}
function addRecordingAudio(stream) {
  if (!recordingAudioContext || !recordingAudioDestination || recordingAudioStreams.has(stream.id)) return;
  const tracks = stream.getAudioTracks().filter(track => track.readyState === 'live');
  if (!tracks.length) return;
  const source = recordingAudioContext.createMediaStreamSource(new MediaStream(tracks));
  source.connect(recordingAudioDestination);
  recordingAudioNodes.push(source);
  recordingAudioStreams.add(stream.id);
}
async function disposeRecordingAudio() {
  recordingAudioNodes.forEach(node => node.disconnect());
  recordingAudioNodes = [];
  recordingAudioStreams = new Set();
  recordingAudioDestination?.stream.getTracks().forEach(track => track.stop());
  recordingAudioDestination = null;
  if (recordingAudioContext && recordingAudioContext.state !== 'closed') await recordingAudioContext.close();
  recordingAudioContext = null;
}
async function startRecording(stream) {
  if (recorder) return;
  if (!window.MediaRecorder) throw Error('Recording is not supported in this browser.');
  if (!stream.getVideoTracks().some(track => track.readyState === 'live')) {
    throw Error('A live screen video is required to create a replay.');
  }
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) throw Error('Audio mixing is not supported in this browser.');
  try {
    recordingAudioContext = new AudioContextClass();
    recordingAudioDestination = recordingAudioContext.createMediaStreamDestination();
    await recordingAudioContext.resume();
    if (recordingAudioContext.state !== 'running') throw Error('The browser could not start meeting audio recording.');
    recordingAudioStreams = new Set();
    recordingAudioNodes = [];
    addRecordingAudio(stream);
    if (voiceStream) addRecordingAudio(voiceStream);
    const recordedStream = new MediaStream([
      ...stream.getVideoTracks(),
      ...recordingAudioDestination.stream.getAudioTracks()
    ]);
    const mimeType = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
      .find(type => MediaRecorder.isTypeSupported(type));
    if (!mimeType) throw Error('This browser cannot create a WebM replay. Please use Chrome or Edge.');
    recordingChunks = [];
    recordingBytes = 0;
    const activeRecorder = new MediaRecorder(recordedStream, {
      mimeType,
      videoBitsPerSecond: 800000,
      audioBitsPerSecond: 96000
    });
    recorder = activeRecorder;
    recordingFinished = new Promise((resolve, reject) => {
      activeRecorder.addEventListener('dataavailable', event => {
        if (!event.data.size) return;
        recordingChunks.push(event.data);
        recordingBytes += event.data.size;
        if (recordingBytes > 52428800 && recorder === activeRecorder) {
          message('The 50 MB replay limit was reached. Ending this meeting recording.');
          reset();
        }
      });
      activeRecorder.addEventListener('stop', () => resolve(new Blob(recordingChunks, {type:activeRecorder.mimeType || 'video/webm'})), {once:true});
      activeRecorder.addEventListener('error', event => reject(event.error || Error('The meeting recording failed.')), {once:true});
    });
    activeRecorder.start(1000);
    recordedStream.getVideoTracks().forEach(track => track.addEventListener('ended', () => {
      if (recorder !== activeRecorder) return;
      finishRecordingAndSave()
        .then(replay => {
          if (!replay) return;
          el('shareLatestReplayLink').value = replay.link;
          el('shareLatestReplay').hidden = false;
          message(replay.libraryError
            ? 'Screen replay saved, but the library could not refresh: ' + replay.libraryError
            : 'Screen replay saved. Copy its link from the Share Screen panel.');
        })
        .catch(err => message('Screen recording ended, but its replay could not be saved: ' + err.message));
    }, {once:true}));
    message('Meeting recording is on. Guests must agree to the recording notice before joining.');
  } catch (err) {
    recorder = null;
    recordingFinished = null;
    recordingChunks = [];
    recordingBytes = 0;
    await disposeRecordingAudio();
    throw err;
  }
}
function finishRecordingAndSave() {
  if (recordingSavePromise) return recordingSavePromise;
  if (!recorder) return null;
  const activeRecorder = recorder;
  if (activeRecorder.state !== 'inactive') activeRecorder.stop();
  const finished = recordingFinished;
  recorder = null;
  recordingFinished = null;
  recordingSavePromise = (async () => {
    try {
      const blob = await finished;
      capture?.getTracks().forEach(track => track.stop());
      sourceStreams.forEach(stream => stream.getTracks().forEach(track => track.stop()));
      if (!blob.size) throw Error('The meeting recording is empty.');
      if (blob.size > 52428800) throw Error('This recording exceeds the 50 MB replay limit. End shorter sessions or remove old recordings from Supabase Storage.');
      const replayCode = createMeetingCode();
      const objectPath = `${replayCode}.webm`;
      const client = await ensureSupabase();
      const {error:uploadError} = await client.storage.from(REPLAY_BUCKET).upload(objectPath, blob, {
        contentType: 'video/webm',
        cacheControl: '0',
        upsert: false
      });
      if (uploadError) throw uploadError;
      const title = `PixelPress meeting ${new Date().toLocaleString()}`;
      const {error:saveError} = await client.rpc('save_screen_share_replay', {
        p_replay_code: replayCode,
        p_title: title,
        p_size_bytes: blob.size
      });
      if (saveError) {
        const {error:cleanupError} = await client.storage.from(REPLAY_BUCKET).remove([objectPath]);
        if (cleanupError) throw Error(`${saveError.message}; uploaded file cleanup also failed: ${cleanupError.message}`);
        throw saveError;
      }
      const result = {link:replayLink(replayCode), libraryError:null};
      try { await loadReplayLibrary(); }
      catch (err) { result.libraryError = err.message; }
      return result;
    } finally {
      recordingChunks = [];
      recordingBytes = 0;
      await disposeRecordingAudio();
    }
  })().finally(() => { recordingSavePromise = null; });
  return recordingSavePromise;
}
function reset() {
  if (resetPromise) return resetPromise;
  resetPromise = (async () => {
    exitViewer();
    const meetingCode = activeMeetingCode;
    const wasHost = isHost;
    activeMeetingCode = null;
    active = false;
    isHost = false;
    const savePromise = wasHost ? finishRecordingAndSave() : Promise.resolve(null);
    for (const call of calls) call.close();
    for (const conn of connections) conn.close();
    calls.clear(); connections.clear(); participantProfiles.clear(); localGuestProfile = null;
    peer?.destroy(); peer = null;
    let savedReplay = null;
    let recordingError = null;
    try { savedReplay = await savePromise; }
    catch (err) { recordingError = err; }
    capture?.getTracks().forEach(t => t.stop()); capture = null;
    for (const source of sourceStreams) source.getTracks().forEach(t => t.stop()); sourceStreams = [];
    videoTiles.forEach(video => { video.srcObject = null; video.remove(); }); videoTiles.clear();
    videoLabels.forEach(label => label.remove()); videoLabels.clear();
    videoBackdrops.forEach(backdrop => { backdrop.srcObject = null; backdrop.remove(); }); videoBackdrops.clear();
    voiceStream?.getTracks().forEach(t => t.stop()); voiceStream = null; voiceEnabled = false;
    el('shareAudioOut').srcObject = null; el('shareAudio').textContent = 'Join voice'; el('shareAudio').setAttribute('aria-pressed','false');
    el('shareWaiting').hidden = false;
    el('shareLive').hidden = true;
    el('shareReplayPlayer').hidden = true;
    el('shareReplayVideo').pause();
    el('shareReplayVideo').removeAttribute('src');
    el('shareTitle').textContent = 'Share Screen';
    replayMode = false;
    el('shareDescription').textContent = 'The admin starts and records meetings. Guests register before joining.';
    el('shareJoinForm').hidden = false;
    el('shareStart').disabled = false;
    el('shareJoinForm').querySelector('button').disabled = false;
    updateAdminUi();
    if (meetingCode && supabase) {
      try {
        const {error} = await supabase.rpc('close_screen_share_meeting', {p_code: meetingCode});
        if (error) message('Meeting closed locally, but its invite could not be revoked: ' + error.message);
      } catch (err) {
        message('Meeting closed locally, but its invite could not be revoked: ' + err.message);
      }
    }
    if (recordingError) message('Meeting ended, but its replay could not be saved: ' + recordingError.message);
    else if (savedReplay) {
      el('shareLatestReplayLink').value = savedReplay.link;
      el('shareLatestReplay').hidden = false;
      message(savedReplay.libraryError
        ? 'Replay saved, but the library could not refresh: ' + savedReplay.libraryError
        : 'Replay saved. Copy the link below to share it.');
    }
  })().finally(() => { resetPromise = null; });
  return resetPromise;
}
function createPeer(Peer) {
  const p = new Peer();
  peer = p;
  p.on('error', err => { message('Connection issue: ' + err.message + '. Keep the host session open and retry joining.'); });
  p.on('call', call => {
    if (isHost && call.metadata?.kind === 'screen') { call.close(); return; }
    call.answer(voiceStream || undefined);
    trackCall(call, false, (remote) => {
      if (isHost && recorder) addRecordingAudio(remote);
      if (!isHost || call.metadata?.kind !== 'camera' || !remote.getVideoTracks().some(track => track.readyState === 'live')) return;
      for (const conn of connections) {
        if (conn.open && conn.peer !== call.peer) trackCall(p.call(conn.peer, remote, {metadata:{kind:'camera',relayed:true,participantId:call.metadata?.participantId || call.peer}}), false);
      }
      refreshParticipants();
    });
  });
  return p;
}
function refreshParticipants() {
  const list = el('shareParticipants');
  if (!list) return;
  list.replaceChildren();
  if (!isHost) return;
  for (const conn of connections) {
    if (!conn.open) continue;
    const row = document.createElement('div'); row.className = 'share-participant';
    const profile = participantProfiles.get(conn.peer);
    const details = document.createElement('span'); details.className = 'share-participant-info';
    const name = document.createElement('strong');
    name.textContent = profile?.name || `Guest ${conn.peer.slice(0,6)}`;
    details.append(name);
    if (profile) {
      const contact = document.createElement('small');
      contact.textContent = `${profile.email} · ${profile.mobile}`;
      details.append(contact);
    }
    const mute = document.createElement('button'); mute.textContent = 'Mute'; mute.onclick = () => conn.send({type:'host-mute'});
    const remove = document.createElement('button'); remove.textContent = 'Remove'; remove.onclick = () => { conn.send({type:'host-remove'}); conn.close(); connections.delete(conn); refreshParticipants(); };
    row.append(details,mute,remove); list.append(row);
  }
}
function rememberParticipantProfile(peerId, profile) {
  if (typeof peerId !== 'string' || !profile
    || typeof profile.name !== 'string'
    || typeof profile.email !== 'string'
    || typeof profile.mobile !== 'string') return false;
  const safeProfile = {
    name: profile.name.slice(0, 100),
    email: profile.email.slice(0, 254),
    mobile: profile.mobile.slice(0, 20)
  };
  participantProfiles.set(peerId, safeProfile);
  for (const [key, video] of videoTiles) {
    if (video.dataset.participant !== peerId) continue;
    const label = videoLabels.get(key);
    if (label) label.textContent = safeProfile.name;
  }
  refreshParticipants();
  return true;
}
function bindConnection(conn) {
  connections.add(conn);
  conn.on('data', data => {
    if (isHost && data?.type === 'guest-profile') {
      if (!rememberParticipantProfile(conn.peer, data.profile)) return;
      const profileMessage = {type:'participant-profile', peerId:conn.peer, profile:participantProfiles.get(conn.peer)};
      for (const participant of connections) if (participant.open) participant.send(profileMessage);
      return;
    }
    if (!isHost && data?.type === 'participant-profile') {
      rememberParticipantProfile(data.peerId, data.profile);
      return;
    }
    if (data?.type === 'host-remove') { reset(); message('The host removed you from the meeting.'); }
    if (data?.type === 'host-mute') {
      voiceStream?.getAudioTracks().forEach(track => { track.enabled = false; });
      sourceStreams.forEach(stream => stream.getTracks().forEach(track => { if (track.kind === 'audio' || stream.getVideoTracks().length) track.enabled = false; }));
      el('shareAudio').textContent = 'Mic muted by host'; el('shareAudio').setAttribute('aria-pressed','false');
      message('The host muted your meeting media.');
    }
  });
  conn.on('close', () => { connections.delete(conn); participantProfiles.delete(conn.peer); refreshParticipants(); });
  conn.on('open', refreshParticipants);
}
function live() {
  el('shareLive').hidden = false;
  el('shareJoinForm').hidden = true;
  el('shareStart').hidden = true;
  updateAdminUi();
}
function trackCall(call, viewer, onStream) {
  calls.add(call);
  call.on('stream', remote => {
    if (isHost && recorder) addRecordingAudio(remote);
    if (remote.getVideoTracks().length) showStream(remote, call.metadata?.kind || 'camera', call.metadata?.participantId || call.peer);
    onStream?.(remote);
    if (remote.getAudioTracks().length) { const audioOnly = new MediaStream(remote.getAudioTracks()); el('shareAudioOut').srcObject = audioOnly; el('shareAudioOut').muted = false; el('shareAudioOut').play().catch(() => message('Tap Join voice once more to allow audio playback.')); }
  });
  call.on('close', () => {
    calls.delete(call);
    if (viewer && active && calls.size === 0) { reset(); message('Presenter ended the session.'); }
  });
  call.on('error', err => message(err.message));
}
el('shareScreenButton').onclick = () => { dialog.showModal(); };
el('shareClose').onclick = () => dialog.close();
dialog.addEventListener('close', () => { reset(); message(''); });
el('shareLeave').onclick = () => { reset(); message('Session ended.'); };
el('shareStart').onclick = async () => {
  message('');
  el('shareStart').disabled = true;
  try {
    const client = await ensureSupabase();
    const {data, error} = await client.auth.getUser();
    if (error) throw error;
    if (!isAdmin(data.user)) throw Error('Sign in with the admin account before starting a meeting.');
    currentUser = data.user;
    updateAdminUi();
    if (!navigator.mediaDevices?.getDisplayMedia) {
      throw Error('This browser cannot share a screen. Start the meeting in a browser that supports screen capture; guests can join from phones.');
    }
    try {
      capture = await navigator.mediaDevices.getDisplayMedia({video:{frameRate:{ideal:30,max:60}},audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
    } catch (err) {
      throw Error(err.name === 'NotAllowedError' || err.name === 'AbortError'
        ? 'Screen capture was cancelled. Allow screen sharing and try again.'
        : `Could not start screen capture: ${err.message}`);
    }
    if (!capture.getVideoTracks().some(track => track.readyState === 'live')) {
      throw Error('The browser did not provide a live screen video. Allow screen sharing and try again.');
    }
    const Peer = await loadPeer();
    if (!dialog.open) { reset(); return; }
    const p = createPeer(Peer);
    p.on('open', async id => {
      const code = createMeetingCode();
      activeMeetingCode = code;
      try {
        const {error: meetingError} = await client.rpc('create_screen_share_meeting', {
          p_code: code, p_peer_id: id
        });
        if (meetingError) throw meetingError;
        if (!dialog.open) {
          const {error:closeError} = await client.rpc('close_screen_share_meeting', {p_code: code});
          if (closeError) message('Meeting invite could not be revoked: ' + closeError.message);
          await reset();
          return;
        }
        if (capture) await startRecording(capture);
        live(); active = true; isHost = true;
        updateAdminUi();
        if (capture) showStream(capture, 'screen');
        el('shareInvite').value = meetingInviteLink(code);
        message(capture.getAudioTracks().length ? 'Screen and tab audio ready. Share this invite link.' : 'Screen ready. Share this invite link.');
      } catch (err) {
        reset();
        message('Could not create an authorized meeting: ' + err.message);
      }
    });
    p.on('connection', conn => {
      bindConnection(conn);
      conn.on('open', () => {
        if (isHost) {
          for (const [peerId, profile] of participantProfiles) {
            conn.send({type:'participant-profile', peerId, profile});
          }
        }
        if (!capture && voiceStream) trackCall(p.call(conn.peer, voiceStream, {metadata:{kind:'voice'}}), false);
        if (capture) {
          trackCall(p.call(conn.peer, capture, {metadata:{kind:'screen'}}), false);
          if (voiceStream) trackCall(p.call(conn.peer, voiceStream, {metadata:{kind:'voice'}}), false);
        }
        for (const source of sourceStreams) {
          const kind = source.getVideoTracks().length ? 'camera' : 'voice';
          trackCall(p.call(conn.peer, source, {metadata:{kind,participantId:p.id}}), false);
        }
      });
    });
    if (capture) capture.getVideoTracks()[0].onended = () => { reset(); message('Screen sharing stopped.'); };
  } catch (err) {
    reset();
    message(err.name === 'NotAllowedError' ? 'Screen capture was cancelled. Tap Start sharing again to create a voice session.' : err.message);
  }
};
el('shareJoinForm').onsubmit = async e => {
  e.preventDefault(); message('');
  let code = el('shareCode').value.trim();
  const profile = {
    name: el('guestName').value.trim(),
    email: el('guestEmail').value.trim(),
    mobile: el('guestPhone').value.trim()
  };
  if (!profile.name || !profile.email || !profile.mobile || !el('guestRecordingConsent').checked) {
    message('Enter your name, email and mobile number, then agree to the recording notice.');
    return;
  }
  try { if (/^https?:\/\//i.test(code)) code = new URL(code).searchParams.get('share') || ''; } catch { code = ''; }
  if (!/^[0-9a-f]{48}$/i.test(code)) { message('Enter a valid meeting code or invite link.'); return; }
  el('shareJoinForm').querySelector('button').disabled = true;
  try {
    const client = await ensureSupabase();
    const {data:meetings, error:meetingError} = await client.rpc('register_screen_share_guest', {
      p_code: code.toLowerCase(),
      p_name: profile.name,
      p_email: profile.email,
      p_mobile: profile.mobile,
      p_recording_consent: el('guestRecordingConsent').checked
    });
    if (meetingError) throw meetingError;
    const meeting = meetings?.[0];
    if (!meeting) throw Error('Meeting not found or its invite has expired.');
    localGuestProfile = profile;
    const Peer = await loadPeer();
    if (!dialog.open) { reset(); return; }
    const p = createPeer(Peer);
    p.on('open', () => {
      const conn = p.connect(meeting.peer_id); bindConnection(conn);
      conn.on('open', () => {
        conn.send({type:'guest-profile', profile});
        active = true; isHost = false; live(); el('shareInvite').value = location.href;
        message('Connected. Waiting for the host’s screen.');
      });
      conn.on('error', err => { reset(); message(err.message); });
      conn.on('close', () => { if(active) { reset(); message('Session disconnected.'); } });
    });

  } catch (err) {
    reset();
    const missingGuestRpc = err.code === 'PGRST202'
      || /register_screen_share_guest.*schema cache/i.test(err.message || '');
    message(missingGuestRpc
      ? 'Supabase is missing the guest-registration function. Run the latest guest-registration and replay migration in SQL Editor, then run: NOTIFY pgrst, \'reload schema\';'
      : err.message);
  }
};
el('shareCopy').onclick = async () => {
  try { await navigator.clipboard.writeText(el('shareInvite').value); message('Invite copied.'); }
  catch { el('shareInvite').focus(); el('shareInvite').select(); message('Invite selected. Copy it manually.'); }
};
const pageUrl = new URL(location.href);
const replayInvite = pageUrl.searchParams.get('replay');
const invite = pageUrl.searchParams.get('share');
if (invite) {
  el('shareCode').value = invite;
  dialog.showModal();
} else if (replayInvite) {
  dialog.showModal();
  openReplay(replayInvite);
}

const stage = el('shareStage');
const viewer = dialog.querySelector('.share-shell');
let theater = false;
function fullscreenElement() {
  return document.fullscreenElement || document.webkitFullscreenElement || null;
}
function exitViewer() {
  theater = false;
  dialog.classList.remove('share-theater', 'share-viewer-open');
  document.documentElement.classList.remove('share-viewer-open');
  document.body.classList.remove('share-viewer-open');
  if (fullscreenElement() === viewer) {
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    else document.webkitExitFullscreen?.();
  }
  try { screen.orientation?.unlock?.(); } catch {}
  el('shareFullscreen').textContent = 'Fullscreen / landscape';
}
async function enterViewer() {
  theater = true;
  dialog.classList.add('share-theater', 'share-viewer-open');
  document.documentElement.classList.add('share-viewer-open');
  document.body.classList.add('share-viewer-open');
  try {
    if (viewer.requestFullscreen) await viewer.requestFullscreen();
    else if (viewer.webkitRequestFullscreen) viewer.webkitRequestFullscreen();
  } catch { /* Keep the viewport-sized viewer when native fullscreen is unavailable. */ }
  try { await screen.orientation?.lock?.('landscape'); } catch {
    message('Rotate your device to landscape for a wider view.');
  }
  el('shareFullscreen').textContent = 'Exit fullscreen view';
}
el('shareFullscreen').onclick = () => theater ? exitViewer() : enterViewer();
const handleFullscreenChange = () => {
  if (!fullscreenElement() && theater) exitViewer();
};
document.addEventListener('fullscreenchange', handleFullscreenChange);
document.addEventListener('webkitfullscreenchange', handleFullscreenChange);

el('shareAudio').onclick = async () => {
  if (!peer || !active) { message('Join a session before enabling voice.'); return; }
  if (voiceEnabled) {
    voiceStream?.getTracks().forEach(t => t.stop()); voiceStream = null; voiceEnabled = false;
    el('shareAudio').textContent = 'Join voice'; el('shareAudio').setAttribute('aria-pressed','false');
    message('Microphone muted.'); return;
  }
  if (!navigator.mediaDevices?.getUserMedia) { message('Microphone is unavailable in this browser.'); return; }
  try {
    voiceStream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
    voiceEnabled = true;
    if (isHost && recorder) addRecordingAudio(voiceStream);
    el('shareAudio').textContent = 'Mute mic'; el('shareAudio').setAttribute('aria-pressed','true');
    if (capture) {
      for (const conn of connections) if (conn.open) trackCall(peer.call(conn.peer, voiceStream, {metadata:{kind:'voice'}}), false);
      message('Microphone is on. Screen sharing stays connected.');
    } else {
      const presenter = el('shareCode').value.trim() || new URL(location.href).searchParams.get('share') || '';
      trackCall(peer.call(presenter, voiceStream, {metadata:{kind:'voice'}}), false);
      message('Microphone is on. Waiting for presenter audio…');
    }
    el('shareAudioOut').muted = false; el('shareAudioOut').play().catch(() => {});
  } catch (err) { voiceStream = null; message(err.message || 'Microphone permission was not granted.'); }
};


async function shareSource(kind) {
  if (!peer || !active) { message('Start or join a session first.'); return; }
  if (kind === 'screen' && !isHost) { message('Only the meeting host can share a screen.'); return; }
  if (kind === 'camera') {
    const current = sourceStreams.find(stream => stream.getVideoTracks().some(track => track.readyState === 'live'));
    if (current) { current.getTracks().forEach(track => track.stop()); sourceStreams = sourceStreams.filter(stream => stream !== current); el('shareCamera').textContent = 'Share camera'; el('shareCamera').setAttribute('aria-pressed','false'); message('Camera turned off.'); return; }
  }
  if (kind === 'camera' && (cameraStarting || sourceStreams.some(stream => stream.getVideoTracks().some(track => track.readyState === 'live')))) return;
  let source;
  try {
    if (kind === 'camera') {
      cameraStarting = true;
      source = await navigator.mediaDevices.getUserMedia({video:{facingMode:'user'},audio:false});
    } else {
      if (!navigator.mediaDevices?.getDisplayMedia) throw Error('This mobile browser does not support device screen capture. Use Share camera or open the session on a desktop browser.');
      source = await navigator.mediaDevices.getDisplayMedia({video:true,audio:true});
    }
      if (kind === 'screen' && isHost && !recorder) await startRecording(source);
    sourceStreams.push(source);
    if (kind === 'camera') { el('shareCamera').textContent = 'Turn camera off'; el('shareCamera').setAttribute('aria-pressed','true'); }
    const id = peer.id;
    for (const conn of connections) if (conn.open) trackCall(peer.call(conn.peer, source, {metadata:{kind,participantId:peer.id}}), false);
    if (id) showStream(source, kind);
    source.getVideoTracks()[0].onended = () => {
      source.getTracks().forEach(t => t.stop());
      sourceStreams = sourceStreams.filter(item => item !== source);
      if (kind === 'camera') { el('shareCamera').textContent = 'Share camera'; el('shareCamera').setAttribute('aria-pressed','false'); }
    };
    message(kind === 'camera' ? 'Camera is shared with the room.' : 'Screen shared. For a clean view, choose the app or window instead of the PixelPress preview.');
  } catch (err) {
    if (source && !sourceStreams.includes(source)) source.getTracks().forEach(track => track.stop());
    message(err.message || 'Could not start this video source.');
  }
  finally { if (kind === 'camera') cameraStarting = false; }
}
el('shareCamera').onclick = () => shareSource('camera');
el('shareDeviceScreen').onclick = () => shareSource('screen');
el('shareMenuToggle').onclick = () => { const menu = el('shareMenu'); menu.hidden = !menu.hidden; el('shareMenuToggle').setAttribute('aria-expanded', String(!menu.hidden)); };
