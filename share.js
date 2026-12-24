const el = id => document.getElementById(id);
const dialog = el('shareDialog');
let peer, capture, connections = new Set(), calls = new Set(), active = false, isHost = false;
let library, voiceStream, voiceEnabled = false, sourceStreams = [];
let cameraStarting = false;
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
function refreshStageLayout() {
  const stage = el('shareStage');
  const cameras = [...videoTiles.values()].filter(video => video.dataset.kind === 'camera').length;
  stage.style.setProperty('--camera-count', Math.max(1, cameras));
  [...videoTiles.values()].filter(video => video.dataset.kind === 'camera').forEach((video, index) => video.style.setProperty('--camera-index', index));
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
    el('shareStage').append(video);
    videoTiles.set(key, video);
  }
  video.dataset.kind = kind;
  if (kind === 'camera' && participantId) video.dataset.participant = participantId;
  video.srcObject = stream;
  refreshStageLayout();
  el('shareWaiting').hidden = true;
  video.play().catch(() => {});
  stream.getVideoTracks().forEach(track => track.addEventListener('ended', () => {
    if (video.srcObject !== stream) return;
    video.remove(); videoTiles.delete(key);
    refreshStageLayout();
    el('shareWaiting').hidden = videoTiles.size > 0;
  }, {once:true}));
}
function reset() {
  exitViewer();
  active = false;
  isHost = false;
  for (const call of calls) call.close();
  for (const conn of connections) conn.close();
  calls.clear(); connections.clear();
  peer?.destroy(); peer = null;
  capture?.getTracks().forEach(t => t.stop()); capture = null;
  for (const source of sourceStreams) source.getTracks().forEach(t => t.stop()); sourceStreams = [];
  videoTiles.forEach(video => { video.srcObject = null; video.remove(); }); videoTiles.clear();
  voiceStream?.getTracks().forEach(t => t.stop()); voiceStream = null; voiceEnabled = false;
  el('shareAudioOut').srcObject = null; el('shareAudio').textContent = 'Join voice'; el('shareAudio').setAttribute('aria-pressed','false');
  el('shareWaiting').hidden = false;
  el('shareLive').hidden = true;
  el('shareJoinForm').hidden = false;
  el('shareStart').hidden = false;
  el('shareStart').disabled = false;
  el('shareJoinForm').querySelector('button').disabled = false;
}
function createPeer(Peer) {
  const p = new Peer();
  peer = p;
  p.on('error', err => { message('Connection issue: ' + err.message + '. Keep the host session open and retry joining.'); });
  p.on('call', call => {
    call.answer(voiceStream || undefined);
    trackCall(call, false, (remote) => {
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
    const name = document.createElement('span'); name.textContent = `Participant ${conn.peer.slice(0,6)}`;
    const mute = document.createElement('button'); mute.textContent = 'Mute'; mute.onclick = () => conn.send({type:'host-mute'});
    const remove = document.createElement('button'); remove.textContent = 'Remove'; remove.onclick = () => { conn.send({type:'host-remove'}); conn.close(); connections.delete(conn); refreshParticipants(); };
    row.append(name,mute,remove); list.append(row);
  }
}
function bindConnection(conn) {
  connections.add(conn);
  conn.on('data', data => {
    if (data?.type === 'host-remove') { reset(); message('The host removed you from the meeting.'); }
    if (data?.type === 'host-mute') {
      voiceStream?.getAudioTracks().forEach(track => { track.enabled = false; });
      sourceStreams.forEach(stream => stream.getTracks().forEach(track => { if (track.kind === 'audio' || stream.getVideoTracks().length) track.enabled = false; }));
      el('shareAudio').textContent = 'Mic muted by host'; el('shareAudio').setAttribute('aria-pressed','false');
      message('The host muted your meeting media.');
    }
  });
  conn.on('close', () => { connections.delete(conn); refreshParticipants(); });
  conn.on('open', refreshParticipants);
}
function live() {
  el('shareLive').hidden = false;
  el('shareJoinForm').hidden = true;
  el('shareStart').hidden = true;
}
function trackCall(call, viewer, onStream) {
  calls.add(call);
  call.on('stream', remote => {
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
    if (navigator.mediaDevices?.getDisplayMedia) {
      try {
        capture = await navigator.mediaDevices.getDisplayMedia({video:{frameRate:{ideal:30,max:60}},audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
      } catch (err) {
        if (err.name === 'NotAllowedError' || err.name === 'AbortError') throw err;
        capture = null;
      }
    }
    const Peer = await loadPeer();
    if (!dialog.open) { reset(); return; }
    const p = createPeer(Peer);
    p.on('open', id => {
      live(); active = true; isHost = true;
      if (capture) showStream(capture, 'screen');
      const url = new URL(location.href); url.searchParams.set('share', id);
      el('shareInvite').value = url.toString();
      message(capture ? (capture.getAudioTracks().length ? 'Screen and tab audio ready. Share this invite link.' : 'Screen ready. Share this invite link.') : 'Mobile session ready. Share this link, then tap Join voice to talk.');
    });
    p.on('connection', conn => {
      bindConnection(conn);
      conn.on('open', () => {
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
  try { if (/^https?:\/\//i.test(code)) code = new URL(code).searchParams.get('share') || ''; } catch { code = ''; }
  if (!code) { message('Enter a meeting code or invite link.'); return; }
  el('shareJoinForm').querySelector('button').disabled = true;
  try {
    const Peer = await loadPeer();
    if (!dialog.open) { reset(); return; }
    const p = createPeer(Peer);
    p.on('open', () => {
      const conn = p.connect(code); bindConnection(conn);
      conn.on('open', () => { active = true; isHost = false; live(); el('shareInvite').value = location.href; message('Connected. Waiting for screen…'); });
      conn.on('error', err => { reset(); message(err.message); });
      conn.on('close', () => { if(active) { reset(); message('Session disconnected.'); } });
    });

  } catch (err) { reset(); message(err.message); }
};
el('shareCopy').onclick = async () => {
  try { await navigator.clipboard.writeText(el('shareInvite').value); message('Invite copied.'); }
  catch { el('shareInvite').focus(); el('shareInvite').select(); message('Invite selected. Copy it manually.'); }
};
const invite = new URL(location.href).searchParams.get('share');
if (invite) { el('shareCode').value = invite; dialog.showModal(); }

const stage = el('shareStage');
const viewer = dialog.querySelector('.share-shell');
let theater = false;
function exitViewer() {
  theater = false;
  dialog.classList.remove('share-theater');
  if (document.fullscreenElement === viewer) document.exitFullscreen().catch(() => {});
  try { screen.orientation?.unlock?.(); } catch {}
  el('shareFullscreen').textContent = 'Fullscreen / landscape';
}
async function enterViewer() {
  theater = true;
  dialog.classList.add('share-theater');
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
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && theater) exitViewer();
});
document.addEventListener('webkitfullscreenchange', () => {
  if (!document.webkitFullscreenElement && theater) exitViewer();
});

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
  } catch (err) { message(err.message || 'Could not start this video source.'); }
  finally { if (kind === 'camera') cameraStarting = false; }
}
el('shareCamera').onclick = () => shareSource('camera');
el('shareDeviceScreen').onclick = () => shareSource('screen');
el('shareMenuToggle').onclick = () => { const menu = el('shareMenu'); menu.hidden = !menu.hidden; el('shareMenuToggle').setAttribute('aria-expanded', String(!menu.hidden)); };
