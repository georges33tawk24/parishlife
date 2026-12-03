/* Purpose: voice and video calls between the two people of a chat (owner, 28 November 2026), peer to peer over WebRTC.
   The API only passes the offer and the answer between the two portals over the live channel (model/live.js); the
   sound and picture go straight between the two browsers, found through the STUN servers the API names
   (Calls:IceServers); with a relay set up (Cloudflare's TURN on parish-life.org), a call between two very restrictive
   networks goes through the relay instead of failing. A call rings where the other person has ParishLife open, or on their
   devices through push when it is closed; when nobody can be reached, or nobody answers, the API leaves a "missed call"
   message in the chat.
   Main members: startCall (a chat's call buttons), hangUp, CallLayer (mounted once by the shell: the incoming ring
   and the call screen). Trickle ICE (owner, 29 November 2026: calls were slow to start and stuck on "Connecting"): the
   offer and the answer go at once, and each side's network candidates follow as the browser finds them (batched every
   150 ms), so a call rings at once and a relay route that takes a few seconds is not cut off. A candidate that arrives
   before its call or its remote description waits for it. When the other person has ParishLife closed, the API rings their
   devices through push ("Calling their phone…"); the tab they open receives the call (model/live.js holds it until this
   screen listens).
   On the call (owner, 29 November 2026): share the screen (it takes the picture's place; a voice call keeps an empty picture
   channel for it, so nothing is renegotiated), go back to ParishLife with the call made small (a button, or going back or to
   another page), drag your own picture or the small call to any corner, and switch between the front and back cameras on a
   phone. The two browsers tell each other "sharing" and "camera off" over a small data channel of their own. */
import { useEffect, useReducer, useSyncExternalStore } from 'react';
import { t } from '../../../lib/i18n.js';
import { toast, Avatar } from '../../ui/ui.jsx';
import { Icon } from '../../ui/icons.jsx';
import { onCall, pollNow } from '../../model/live.js';
import { callSettings, placeCall, answerCall, endCall, sendCandidates } from '../../model/modules/communications.js';
import { loadNames, nameOf } from '../../model/names.js';

const L = t;
const RING_MS = 45000;

/* The one call this tab knows about (null when there is none). */
let call = null;
const watchers = new Set();
const set = patch => {
  call = patch === null ? null : { ...call, ...patch };
  watchers.forEach(fn => fn());
};
const subscribe = fn => {
  watchers.add(fn);
  return () => watchers.delete(fn);
};
const snapshot = () => call;

/* The STUN servers and, when the parish's Azure relay is set up, its TURN servers with short-lived credentials: read for each
   call (kept ten minutes), so a page left open never offers expired credentials. */
let servers = { at: 0, list: [] };
async function iceServers() {
  if (Date.now() - servers.at > 600000) {
    const fresh = (await callSettings().catch(() => null))?.iceServers;
    if (fresh) servers = { at: Date.now(), list: fresh };
  }
  return servers.list.map(x =>
    typeof x === 'string'
      ? { urls: x }
      : { urls: x.urls, ...(x.username ? { username: x.username, credential: x.credential } : {}) }
  );
}

/* The other side's candidates: added once this side has its description, kept until then (and kept by call id when they
   arrive before the ring itself). */
const early = new Map();
function addRemote(list) {
  for (const candidate of list) {
    if (call?.pc?.remoteDescription) call.pc.addIceCandidate(candidate).catch(() => {});
    else (call.queued ||= []).push(candidate);
  }
}
function drain() {
  const waiting = call?.queued || [];
  call.queued = [];
  waiting.forEach(candidate => call.pc.addIceCandidate(candidate).catch(() => {}));
}

const CAMERA = { width: { ideal: 1280 }, height: { ideal: 720 } };
async function connection(video, caller) {
  const local = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
    video: video ? { ...CAMERA, facingMode: 'user' } : false
  });
  const pc = new RTCPeerConnection({ iceServers: await iceServers() });
  local.getTracks().forEach(track => pc.addTrack(track, local));
  // a voice call keeps a picture channel too, empty until someone shares their screen (the answer opens it both ways)
  if (caller && !video) pc.addTransceiver('video', { direction: 'sendrecv' });
  // "sharing" and "camera off", straight between the two browsers (the same channel on both sides: nothing to announce)
  const ctl = pc.createDataChannel('ctl', { negotiated: true, id: 0 });
  ctl.onopen = signal;
  ctl.onmessage = e => {
    if (call?.pc !== pc) return;
    let m = null;
    try {
      m = JSON.parse(e.data);
    } catch {
      return;
    }
    set({ peerScreen: m?.screen === true, peerCameraOff: m?.cameraOff === true });
  };
  const remote = new MediaStream();
  pc.ontrack = e => {
    remote.addTrack(e.track);
    set({ remote }); // redraw: the picture or sound has arrived
  };
  // this side's candidates go to the other one as they are found, once the call has its id (the caller's after the ring)
  const outbox = [];
  let timer = null;
  const flush = () => {
    timer = null;
    if (!call?.id || call.pc !== pc) return;
    while (outbox.length) sendCandidates(call.id, outbox.splice(0, 20)).catch(() => {});
  };
  pc.onicecandidate = e => {
    if (!e.candidate?.candidate) return;
    outbox.push({
      candidate: e.candidate.candidate,
      sdpMid: e.candidate.sdpMid,
      sdpMLineIndex: e.candidate.sdpMLineIndex
    });
    timer ||= setTimeout(flush, 150);
  };
  // live as soon as either signal says so (some browsers move the ICE state first)
  const settle = () => {
    if (call?.pc !== pc) return;
    const ice = pc.iceConnectionState;
    if (pc.connectionState === 'connected' || ice === 'connected' || ice === 'completed') {
      if (call.state !== 'live') set({ state: 'live', started: call.started || Date.now() });
    } else if (pc.connectionState === 'failed' || ice === 'failed') {
      hangUp('Failed');
      toast(
        L('The call could not connect', 'تعذّر وصل المكالمة'),
        L(
          'One of the two networks blocks direct calls. Try another network, or write instead.',
          'إحدى الشبكتين تمنع المكالمات المباشرة. جرّب شبكة أخرى، أو اكتب رسالة.'
        ),
        'danger'
      );
    }
  };
  pc.onconnectionstatechange = settle;
  pc.oniceconnectionstatechange = settle;
  return { pc, local, remote, flush, ctl };
}

/* This side's state, told to the other side whenever it changes. */
function signal() {
  if (call?.ctl?.readyState === 'open')
    call.ctl.send(JSON.stringify({ screen: !!call.screen, cameraOff: !!call.cameraOff }));
}
/* The sender of the picture: the camera's, or the empty one of a voice call. */
const videoSender = () =>
  call?.pc?.getTransceivers().find(t => t.mid !== null && t.receiver.track?.kind === 'video')?.sender || null;

/* A phone has a front and a back camera: the switch shows when there is more than one. */
const countCameras = video =>
  video &&
  navigator.mediaDevices
    .enumerateDevices?.()
    .then(list => call && set({ cameras: list.filter(d => d.kind === 'videoinput').length }))
    .catch(() => {});

/** Shares the screen in place of the camera, or stops sharing. */
export async function shareScreen() {
  if (!call?.pc) return;
  if (call.screen) return stopSharing();
  const pc = call.pc;
  try {
    const screen = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15 } }, audio: false });
    const track = screen.getVideoTracks()[0];
    if (call?.pc !== pc || !videoSender()) return screen.getTracks().forEach(t => t.stop());
    track.contentHint = 'detail';
    await videoSender().replaceTrack(track);
    track.onended = stopSharing; // the browser's own "Stop sharing"
    set({ screen });
    signal();
  } catch (error) {
    if (error?.name !== 'NotAllowedError' && error?.name !== 'AbortError')
      toast(L('Your screen could not be shared.', 'تعذّرت مشاركة الشاشة.'), error?.message || '', 'danger');
  }
}
function stopSharing() {
  const screen = call?.screen;
  if (!screen) return;
  screen.getTracks().forEach(t => t.stop());
  videoSender()
    ?.replaceTrack(call.local?.getVideoTracks()[0] || null)
    .catch(() => {});
  set({ screen: null });
  signal();
}

/** Front camera to back camera and back (phones). */
async function flipCamera() {
  const c = call;
  if (!c?.local || c.flipping) return;
  const want = c.facing === 'environment' ? 'user' : 'environment';
  set({ flipping: true });
  c.local.getVideoTracks().forEach(t => t.stop()); // a phone cannot open both cameras at once
  const open = facingMode =>
    navigator.mediaDevices.getUserMedia({ video: { ...CAMERA, facingMode } }).then(m => m.getVideoTracks()[0]);
  let facing = want,
    track = await open({ exact: want }).catch(() => null);
  if (!track) {
    facing = c.facing || 'user';
    track = await open(facing).catch(() => null);
    toast(L('The other camera could not be opened.', 'تعذّر فتح الكاميرا الأخرى.'), '', 'warning');
  }
  if (call?.pc !== c.pc) return track?.stop();
  if (!track) return set({ flipping: false });
  track.enabled = !call.cameraOff;
  if (!call.screen)
    await videoSender()
      ?.replaceTrack(track)
      .catch(() => {});
  set({ local: new MediaStream([...call.local.getAudioTracks(), track]), facing, flipping: false });
}

/* Your own picture and the small call stay where they were dropped: the nearest corner. A tap that does not move opens. */
const corners = { self: 'tr', mini: 'tr' }; // the small call starts clear of the chat's send button
function dragToCorner(e, which, onTap) {
  if (e.button > 0 || e.target.closest('button')) return;
  const el = e.currentTarget,
    x0 = e.clientX,
    y0 = e.clientY;
  let moved = false;
  el.setPointerCapture?.(e.pointerId);
  const move = ev => {
    const dx = ev.clientX - x0,
      dy = ev.clientY - y0;
    moved ||= Math.hypot(dx, dy) > 6;
    if (moved) el.style.translate = `${dx}px ${dy}px`;
  };
  const up = () => {
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', up);
    if (!moved) return onTap?.();
    const before = el.getBoundingClientRect();
    corners[which] =
      (before.top + before.height / 2 < innerHeight / 2 ? 't' : 'b') +
      (before.left + before.width / 2 < innerWidth / 2 ? 'l' : 'r');
    el.dataset.corner = corners[which];
    el.style.translate = '';
    // it glides from where it was dropped into its corner
    const after = el.getBoundingClientRect();
    el.style.translate = `${before.left - after.left}px ${before.top - after.top}px`;
    el.getBoundingClientRect();
    el.style.transition = 'translate .2s ease-out';
    el.style.translate = '';
    setTimeout(() => (el.style.transition = ''), 250);
    set({});
  };
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
}

function cleanup() {
  if (!call) return;
  clearTimeout(call.timer);
  call.local?.getTracks().forEach(track => track.stop());
  call.screen?.getTracks().forEach(track => track.stop());
  call.pc?.close();
  set(null);
}

const refused = (error, video) =>
  error?.name === 'NotAllowedError' || error?.name === 'NotFoundError'
    ? video
      ? L(
          'Allow the microphone and camera for ParishLife to call.',
          'اسمح لـ ParishLife باستخدام الميكروفون والكاميرا للاتصال.'
        )
      : L('Allow the microphone for ParishLife to call.', 'اسمح لـ ParishLife باستخدام الميكروفون للاتصال.')
    : error?.code === 'calls_disabled' // the parish turned this kind of call off (Settings > Calls)
      ? video
        ? L('Video calls are turned off in this parish.', 'مكالمات الفيديو متوقفة في هذه الرعية.')
        : L('Voice calls are turned off in this parish.', 'المكالمات الصوتية متوقفة في هذه الرعية.')
      : error?.message || L('The call could not start.', 'تعذّر بدء المكالمة.');

/** Calls the other person of a chat. */
export async function startCall({ parishId, conversationId, name, peer, video }) {
  if (call) return toast(L('You are already on a call.', 'أنت في مكالمة الآن.'), '', 'info');
  if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined')
    return toast(L('This browser cannot make calls.', 'هذا المتصفح لا يستطيع إجراء المكالمات.'), '', 'danger');
  set({ state: 'starting', video, name, peer, parishId, conversationId });
  const mine = call;
  try {
    const { pc, local, remote, flush, ctl } = await connection(video, true);
    if (call !== mine) {
      // hung up while the browser asked for the microphone
      local.getTracks().forEach(track => track.stop());
      return pc.close();
    }
    set({ pc, local, remote, flush, ctl });
    countCameras(video);
    await pc.setLocalDescription(await pc.createOffer());
    if (call?.pc !== pc) return;
    const placed = await placeCall(parishId, conversationId, video, pc.localDescription.sdp);
    if (!placed.ringing) {
      cleanup();
      pollNow(true); // the missed call is in the chat now
      return toast(
        L(`${name} does not have ParishLife open`, `${name} لا يفتح ParishLife الآن`),
        L('A missed call was left in your chat.', 'تُركت مكالمة فائتة في محادثتكما.'),
        'info'
      );
    }
    if (call?.pc !== pc) return endCall(placed.id, 'Cancelled').catch(() => {});
    set({
      id: placed.id,
      state: 'ringing',
      pushed: !!placed.pushed,
      timer: setTimeout(() => hangUp('NoAnswer'), RING_MS)
    });
    flush(); // the candidates found while the call was being placed
  } catch (error) {
    cleanup();
    toast(refused(error, video), '', 'danger');
  }
}

/** Ends, cancels or declines the call. */
export function hangUp(reason) {
  if (!call) return;
  const { id, state } = call;
  const why = reason || (state === 'ringing' ? 'Cancelled' : state === 'incoming' ? 'Declined' : 'Ended');
  cleanup();
  if (id)
    endCall(id, why)
      .then(() => (why === 'Cancelled' || why === 'NoAnswer' ? pollNow(true) : null))
      .catch(() => {});
}

async function accept() {
  const offer = call;
  if (offer?.state !== 'incoming') return;
  clearTimeout(offer.timer);
  set({ state: 'connecting' });
  try {
    const { pc, local, remote, flush, ctl } = await connection(offer.video, false);
    if (call?.id !== offer.id) {
      local.getTracks().forEach(track => track.stop());
      return pc.close();
    }
    set({ pc, local, remote, flush, ctl });
    countCameras(offer.video);
    await pc.setRemoteDescription({ type: 'offer', sdp: offer.sdp });
    // the caller's picture channel goes both ways, so this side can share its screen in a voice call too
    pc.getTransceivers().forEach(t => {
      if (t.receiver.track?.kind === 'video' && t.direction === 'recvonly') t.direction = 'sendrecv';
    });
    drain();
    await pc.setLocalDescription(await pc.createAnswer());
    await answerCall(offer.id, pc.localDescription.sdp);
  } catch (error) {
    hangUp('Failed');
    toast(refused(error, offer.video), '', 'danger');
  }
}

const ENDED = {
  Declined: ['Call declined', 'رُفضت المكالمة'],
  Busy: ['On another call', 'في مكالمة أخرى'],
  Failed: ['The call could not connect', 'تعذّر وصل المكالمة'],
  NoAnswer: ['Missed call', 'مكالمة فائتة'],
  Cancelled: ['Missed call', 'مكالمة فائتة']
};

async function handle(event) {
  if (event.type === 'call') {
    if (call) return endCall(event.callId, 'Busy').catch(() => {});
    await loadNames(event.parishId, [event.from]).catch(() => {});
    if (call) return endCall(event.callId, 'Busy').catch(() => {});
    set({
      id: event.callId,
      state: 'incoming',
      video: !!event.video,
      sdp: event.sdp,
      peer: event.from,
      parishId: event.parishId,
      conversationId: event.conversationId,
      name: nameOf(event.parishId, event.from) || L('Someone from your parish', 'شخص من رعيتك'),
      queued: early.get(event.callId) || [],
      timer: setTimeout(cleanup, RING_MS + 5000)
    });
    early.clear();
  } else if (event.type === 'call-candidate' && call?.id !== event.callId) {
    // the ring is still on its way (names being read): keep them for it
    if (!call) early.set(event.callId, [...(early.get(event.callId) || []), ...(event.candidates || [])].slice(-60));
  } else if (call?.id !== event.callId) return;
  else if (event.type === 'call-candidate') addRemote(event.candidates || []);
  else if (event.type === 'call-answer') {
    clearTimeout(call.timer);
    set({ state: 'connecting' });
    call.pc
      ?.setRemoteDescription({ type: 'answer', sdp: event.sdp })
      .then(drain)
      .catch(() => hangUp('Failed'));
  } else if (event.type === 'call-taken' && call.state === 'incoming')
    cleanup(); // answered in another tab
  else if (event.type === 'call-end') {
    const live = call.state === 'live';
    cleanup();
    const [en, ar] = live ? ['Call ended', 'انتهت المكالمة'] : ENDED[event.reason] || ['Call ended', 'انتهت المكالمة'];
    toast(L(en, ar), '', 'info');
  }
}

/* One sound engine for the page, started by the person's first click or key (browsers keep sound off until then), so a call
   that arrives later, even while they are in another tab, can ring. */
let audio = null;
const unlock = () => {
  try {
    audio ||= new AudioContext();
    if (audio.state === 'suspended') audio.resume().catch(() => {});
  } catch {
    /* no Web Audio: the system notice still rings */
  }
};
if (typeof window !== 'undefined' && typeof AudioContext !== 'undefined')
  for (const type of ['pointerdown', 'keydown']) addEventListener(type, unlock, { capture: true, passive: true });

/* The ring (owner, 29 November 2026): an incoming call rings like a phone, "ring-ring" every 2.5 seconds; the caller hears a
   soft ringback. Two tones together (440 and 480 Hz), made by the browser: no sound file. */
function useRing(kind) {
  useEffect(() => {
    if (!kind || typeof AudioContext === 'undefined') return;
    unlock();
    const ctx = audio;
    if (!ctx) return;
    const playing = new Set();
    const tone = (at, length, volume) => {
      for (const frequency of [440, 480]) {
        const osc = ctx.createOscillator(),
          gain = ctx.createGain(),
          t0 = ctx.currentTime + at;
        osc.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(volume, t0 + 0.03);
        gain.gain.setValueAtTime(volume, t0 + length - 0.05);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + length);
        osc.connect(gain).connect(ctx.destination);
        osc.onended = () => playing.delete(osc);
        playing.add(osc);
        osc.start(t0);
        osc.stop(t0 + length + 0.02);
      }
    };
    const ring = () => (kind === 'incoming' ? (tone(0, 0.4, 0.2), tone(0.6, 0.4, 0.2)) : tone(0, 1.2, 0.05));
    ring();
    const timer = setInterval(ring, kind === 'incoming' ? 2500 : 4000);
    return () => {
      clearInterval(timer);
      playing.forEach(osc => osc.stop());
    };
  }, [kind]);
}

/* While a call rings here: a system notice with the device's own sound when notices are allowed (seen from another tab or app;
   a tap brings this tab back without reloading it), a vibration on phones, and the tab's title calling out. */
function useCallAlert(c) {
  const incoming = c?.state === 'incoming';
  useEffect(() => {
    if (!incoming) return;
    const title = c.video
      ? L('Incoming video call', 'مكالمة فيديو واردة')
      : L('Incoming voice call', 'مكالمة صوتية واردة');
    const tag = 'call-' + c.id;
    let plain = null;
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      const options = {
        body: c.name,
        tag,
        renotify: true,
        requireInteraction: true,
        vibrate: [400, 200, 400, 200, 400],
        icon: '/assets/images/icons/apple-touch-icon.png',
        data: { url: location.pathname + location.search + location.hash, focusOnly: true }
      };
      (navigator.serviceWorker?.getRegistration() || Promise.resolve(null))
        .then(reg => (reg ? reg.showNotification(title, options) : (plain = new Notification(title, options))))
        .catch(() => {});
    }
    navigator.vibrate?.([400, 200, 400]);
    const original = document.title;
    let lit = false;
    const flash = setInterval(() => {
      lit = !lit;
      document.title = lit ? `📞 ${c.name}` : original;
    }, 1000);
    return () => {
      clearInterval(flash);
      document.title = original;
      plain?.close();
      navigator.serviceWorker
        ?.getRegistration()
        .then(reg => reg?.getNotifications({ tag }))
        .then(list => list?.forEach(n => n.close()))
        .catch(() => {});
    };
  }, [incoming, c?.id]);
}

const attach = stream => el => {
  if (el && stream && el.srcObject !== stream) el.srcObject = stream;
};
const duration = ms => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** The incoming ring and the call screen, over everything. */
export function CallLayer() {
  const c = useSyncExternalStore(subscribe, snapshot);
  const [, tick] = useReducer(n => n + 1, 0);
  useEffect(() => onCall(handle), []);
  useEffect(() => void iceServers(), []); // ready before the first call, so Starting is short
  useEffect(() => () => hangUp(), []); // leaving the portal ends the call
  useEffect(() => {
    if (c?.state !== 'live') return;
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [c?.state]);
  useRing(c?.state === 'incoming' ? 'incoming' : c?.state === 'ringing' ? 'ringing' : null);
  useCallAlert(c);
  useEffect(() => {
    if (!c) return;
    // leaving the page ends a call in progress; a call still ringing here keeps ringing (another tab or the phone may answer it,
    // and a tab opened again picks it up), so it is not declined
    const leave = () => call?.state !== 'incoming' && hangUp();
    // going back, or to another page, makes the call small instead of hiding the page under it
    const away = () => call && call.state !== 'incoming' && !call.mini && set({ mini: true });
    addEventListener('pagehide', leave);
    addEventListener('hashchange', away);
    return () => {
      removeEventListener('pagehide', leave);
      removeEventListener('hashchange', away);
    };
  }, [!!c]);
  if (!c) return null;
  // the other side's picture: their camera in a video call (unless they turned it off), or their screen in any call
  const showVideo =
    c.state === 'live' && c.remote?.getVideoTracks().length > 0 && (c.peerScreen || (c.video && !c.peerCameraOff));
  const mini = !!c.mini && c.state !== 'incoming';
  const expand = () => set({ mini: false });
  const canShare =
    c.state === 'live' && typeof navigator.mediaDevices?.getDisplayMedia === 'function' && !!videoSender();
  const status =
    c.state === 'incoming'
      ? c.video
        ? L('Incoming video call', 'مكالمة فيديو واردة')
        : L('Incoming voice call', 'مكالمة صوتية واردة')
      : c.state === 'starting'
        ? L('Starting…', 'جارٍ البدء…')
        : c.state === 'ringing'
          ? c.pushed
            ? L('Calling their phone…', 'يرنّ على هاتفه…') // ParishLife was closed: their device was rung through a notice
            : L('Ringing…', 'يرنّ…')
          : c.state === 'connecting'
            ? L('Connecting…', 'جارٍ الوصل…')
            : duration(Date.now() - (c.started || Date.now()));
  const toggle = (kind, key) => {
    const off = !c[key];
    c.local?.[kind]().forEach(track => (track.enabled = !off));
    set({ [key]: off });
    signal();
  };
  const mute = (
    <button
      type="button"
      className="call-btn"
      aria-pressed={!!c.muted}
      onClick={() => toggle('getAudioTracks', 'muted')}
      aria-label={c.muted ? L('Unmute', 'إلغاء الكتم') : L('Mute', 'كتم')}
      title={c.muted ? L('Unmute', 'إلغاء الكتم') : L('Mute', 'كتم')}
      data-mute=""
    >
      <Icon name="mic" size={mini ? 18 : 22} />
    </button>
  );
  const end = (
    <button
      type="button"
      className="call-btn call-end"
      onClick={() => hangUp()}
      aria-label={L('End the call', 'إنهاء المكالمة')}
      title={L('End the call', 'إنهاء المكالمة')}
      data-hangup=""
    >
      <Icon name="phone" size={mini ? 18 : 22} />
    </button>
  );
  return (
    <div
      className={
        'call' + (showVideo ? ' call-video' : '') + (c.peerScreen ? ' call-screen' : '') + (mini ? ' call-mini' : '')
      }
      role={mini ? 'region' : 'dialog'}
      aria-modal={mini ? undefined : 'true'}
      aria-label={c.video ? L('Video call', 'مكالمة فيديو') : L('Voice call', 'مكالمة صوتية')}
      data-call={c.state}
      data-corner={mini ? corners.mini : undefined}
      onPointerDown={mini ? e => dragToCorner(e, 'mini', expand) : undefined}
    >
      {showVideo ? (
        <video className="call-remote" autoPlay playsInline ref={attach(c.remote)} />
      ) : (
        <audio autoPlay ref={attach(c.remote)} />
      )}
      {mini ? null : (
        <div className="call-top">
          {c.state === 'incoming' ? (
            <span />
          ) : (
            <button
              type="button"
              className="call-min"
              onClick={() => set({ mini: true })}
              aria-label={L('Back to ParishLife (the call goes on)', 'العودة إلى ParishLife (تستمر المكالمة)')}
              title={L('Back to ParishLife (the call goes on)', 'العودة إلى ParishLife (تستمر المكالمة)')}
              data-minimize=""
            >
              <Icon name="chevD" size={22} />
            </button>
          )}
          <span className="call-lock">
            <Icon name="lock" size={12} />
            {L('Encrypted', 'مشفّرة')}
          </span>
          <span />
        </div>
      )}
      {!mini && (c.screen || (c.video && c.local && !c.cameraOff)) ? (
        <video
          className="call-self"
          autoPlay
          playsInline
          muted
          ref={attach(c.screen || c.local)}
          data-corner={corners.self}
          data-mirror={!c.screen && c.facing !== 'environment' ? '' : undefined}
          onPointerDown={e => dragToCorner(e, 'self')}
          aria-label={L('Your picture: drag it to another corner', 'صورتك: اسحبها إلى زاوية أخرى')}
        />
      ) : null}
      <div className="call-who">
        {showVideo ? null : (
          <Avatar p={{ id: c.peer || c.id, lat: String(c.name || '').replace(/[^\p{L}\s-]/gu, ' ') }} cls="call-av" />
        )}
        <h2 dir="auto">{c.name}</h2>
        <p aria-live="polite">
          {c.screen ? L('Sharing your screen', 'تشارك شاشتك') + ' · ' : ''}
          {status}
        </p>
      </div>
      <div className="call-acts">
        {c.state === 'incoming' ? (
          <>
            <button type="button" className="call-btn call-end" onClick={() => hangUp('Declined')}>
              <Icon name="close" size={24} />
              <span>{L('Decline', 'رفض')}</span>
            </button>
            <button type="button" className="call-btn call-ok" onClick={accept} data-accept="">
              <Icon name={c.video ? 'video' : 'phone'} size={24} />
              <span>{L('Answer', 'رد')}</span>
            </button>
          </>
        ) : mini ? (
          <>
            {mute}
            <button
              type="button"
              className="call-btn"
              onClick={expand}
              aria-label={L('Open the call', 'فتح المكالمة')}
              title={L('Open the call', 'فتح المكالمة')}
              data-expand=""
            >
              <Icon name="expand" size={18} />
            </button>
            {end}
          </>
        ) : (
          <>
            {c.video && c.cameras > 1 ? (
              <button
                type="button"
                className="call-btn"
                onClick={flipCamera}
                disabled={!!c.flipping}
                aria-label={L('Switch camera', 'تبديل الكاميرا')}
                title={L('Switch camera', 'تبديل الكاميرا')}
                data-flip=""
              >
                <Icon name="flip" size={22} />
              </button>
            ) : null}
            {c.video ? (
              <button
                type="button"
                className="call-btn"
                aria-pressed={!!c.cameraOff}
                onClick={() => toggle('getVideoTracks', 'cameraOff')}
                aria-label={c.cameraOff ? L('Camera on', 'تشغيل الكاميرا') : L('Camera off', 'إيقاف الكاميرا')}
                title={c.cameraOff ? L('Camera on', 'تشغيل الكاميرا') : L('Camera off', 'إيقاف الكاميرا')}
                data-camera=""
              >
                <Icon name="video" size={22} />
              </button>
            ) : null}
            {canShare ? (
              <button
                type="button"
                className="call-btn"
                aria-pressed={!!c.screen}
                onClick={shareScreen}
                aria-label={c.screen ? L('Stop sharing', 'إيقاف المشاركة') : L('Share your screen', 'مشاركة شاشتك')}
                title={c.screen ? L('Stop sharing', 'إيقاف المشاركة') : L('Share your screen', 'مشاركة شاشتك')}
                data-share=""
              >
                <Icon name="screen" size={22} />
              </button>
            ) : null}
            {mute}
            {end}
          </>
        )}
      </div>
    </div>
  );
}
