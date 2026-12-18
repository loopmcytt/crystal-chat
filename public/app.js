const socket = io();
const $ = id => document.getElementById(id);
let username = "Player", room = "general", localStream = null, screenStream = null, muted = false;
const peers = new Map();
const pendingIce = new Map();
const rtcConfig = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };

function initials(name) { return (name || "?").trim().charAt(0).toUpperCase(); }
function scrollBottom() { $("messages").scrollTop = $("messages").scrollHeight; }

function addSystem(text) {
  const el = document.createElement("div");
  el.className = "system-message";
  el.textContent = text;
  $("messages").append(el);
  scrollBottom();
}

function addMessage(msg) {
  $("messages").querySelector(".empty-note")?.remove();
  const row = document.createElement("div");
  row.className = "message";
  const avatar = document.createElement("div");
  avatar.className = "avatar";
  avatar.textContent = initials(msg.username);
  const content = document.createElement("div");
  content.className = "message-content";
  const head = document.createElement("div");
  head.className = "message-head";
  const name = document.createElement("strong");
  name.textContent = msg.username;
  const time = document.createElement("time");
  time.textContent = new Date(msg.time).toLocaleTimeString([], {hour:"2-digit", minute:"2-digit"});
  const body = document.createElement("div");
  body.className = "message-text";
  body.textContent = msg.text;
  head.append(name, time);
  content.append(head, body);
  row.append(avatar, content);
  $("messages").append(row);
  scrollBottom();
}

function renderMembers(users) {
  $("memberList").replaceChildren();
  $("memberCount").textContent = users.length;
  users.forEach(user => {
    const row = document.createElement("div");
    row.className = "member";
    const avatar = document.createElement("div");
    avatar.className = "avatar";
    avatar.textContent = initials(user.username);
    const info = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = user.username;
    const status = document.createElement("small");
    status.textContent = "● Online";
    info.append(name, status);
    row.append(avatar, info);
    $("memberList").append(row);
  });
}

function closePeer(id) {
  const pc = peers.get(id);
  if (pc) pc.close();
  peers.delete(id);
  pendingIce.delete(id);
  document.getElementById(`remote-${id}`)?.remove();
}

async function createPeer(id) {
  if (peers.has(id)) return peers.get(id);
  const pc = new RTCPeerConnection(rtcConfig);
  peers.set(id, pc);
  if (localStream) localStream.getTracks().forEach(track => pc.addTrack(track, localStream));
  if (screenStream) screenStream.getTracks().forEach(track => pc.addTrack(track, screenStream));
  pc.onicecandidate = event => {
    if (event.candidate) socket.emit("rtc-ice", {to:id, candidate:event.candidate});
  };
  pc.ontrack = event => {
    let video = document.getElementById(`remote-${id}`);
    if (!video) {
      video = document.createElement("video");
      video.id = `remote-${id}`;
      video.autoplay = true;
      video.playsInline = true;
      $("remoteMedia").append(video);
    }
    if (event.streams[0]) video.srcObject = event.streams[0];
  };
  pc.onconnectionstatechange = () => {
    if (["failed", "closed"].includes(pc.connectionState)) closePeer(id);
  };
  return pc;
}

async function sendOffer(id) {
  const pc = await createPeer(id);
  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  socket.emit("rtc-offer", {to:id, description:pc.localDescription});
}

socket.on("room-state", ({users}) => {
  renderMembers(users);
  users.filter(user => user.id !== socket.id).forEach(user => sendOffer(user.id).catch(console.warn));
});
socket.on("user-joined", user => {
  const current = [...$("memberList").querySelectorAll(".member strong")].map(el => el.textContent);
  if (!current.includes(user.username)) {
    const users = current.map(username => ({username}));
    users.push(user);
    renderMembers(users);
  }
  addSystem(`${user.username} joined the channel`);
});
socket.on("user-left", user => {
  closePeer(user.id);
  const remaining = [...$("memberList").children]
    .filter(el => el.querySelector("strong")?.textContent !== user.username)
    .map(el => ({username:el.querySelector("strong")?.textContent || "Player"}));
  renderMembers(remaining);
});
socket.on("chat-message", addMessage);

socket.on("rtc-offer", async ({from, description}) => {
  try {
    const pc = await createPeer(from);
    await pc.setRemoteDescription(description);
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    socket.emit("rtc-answer", {to:from, description:pc.localDescription});
    const queued = pendingIce.get(from) || [];
    for (const candidate of queued) await pc.addIceCandidate(candidate).catch(console.warn);
    pendingIce.delete(from);
  } catch (error) { console.warn("Voice negotiation failed:", error); }
});
socket.on("rtc-answer", async ({from, description}) => {
  const pc = peers.get(from);
  if (pc && !pc.currentRemoteDescription) {
    await pc.setRemoteDescription(description).catch(console.warn);
    const queued = pendingIce.get(from) || [];
    for (const candidate of queued) await pc.addIceCandidate(candidate).catch(console.warn);
    pendingIce.delete(from);
  }
});
socket.on("rtc-ice", async ({from, candidate}) => {
  const pc = peers.get(from);
  if (pc?.remoteDescription) await pc.addIceCandidate(candidate).catch(console.warn);
  else {
    if (!pendingIce.has(from)) pendingIce.set(from, []);
    pendingIce.get(from).push(candidate);
  }
});

function joinRoom(nextRoom) {
  if (!nextRoom || nextRoom === room && socket.connected) return;
  room = nextRoom;
  $("roomTitle").textContent = room;
  $("messageInput").placeholder = `Message #${room}…`;
  document.querySelectorAll(".channel").forEach(button =>
    button.classList.toggle("active", button.dataset.room === room));
  $("messages").innerHTML = `<div class="welcome-card"><div class="welcome-gem">◆</div><h1>Welcome to <span>Crystal Chat</span></h1><p>Talk <b>·</b> Play <b>·</b> Share</p></div><div class="date-divider"><span></span>Today<span></span></div><div class="empty-note">This is the beginning of your conversation.</div>`;
  for (const id of [...peers.keys()]) closePeer(id);
  if (socket.connected) socket.emit("join-room", {username, room});
}

document.querySelectorAll(".channel").forEach(button =>
  button.addEventListener("click", () => joinRoom(button.dataset.room)));

$("joinForm").addEventListener("submit", event => {
  event.preventDefault();
  username = $("username").value.trim().slice(0,24) || "Player";
  $("profileName").textContent = username;
  $("myAvatar").textContent = initials(username);
  $("joinModal").classList.add("hidden");
  if (socket.connected) socket.emit("join-room", {username, room});
});
$("messageForm").addEventListener("submit", event => {
  event.preventDefault();
  const input = $("messageInput");
  const value = input.value.trim();
  if (value && socket.connected) {
    socket.emit("chat-message", value);
    input.value = "";
  }
});
socket.on("connect", () => {
  if (!$("joinModal").classList.contains("hidden")) return;
  socket.emit("join-room", {username, room});
});
socket.on("disconnect", () => addSystem("Connection lost. Reconnecting…"));

$("membersToggle").addEventListener("click", () => $("membersPanel").classList.toggle("open"));
$("settingsBtn").addEventListener("click", () => alert("Settings and account login can be added in the next setup step."));

$("joinVoice").addEventListener("click", async () => {
  try {
    if (localStream) {
      localStream.getTracks().forEach(track => track.stop());
      localStream = null;
      for (const pc of peers.values()) {
        pc.getSenders().filter(sender => sender.track?.kind === "audio")
          .forEach(sender => pc.removeTrack(sender));
      }
      $("joinVoice").textContent = "🎙  Join Voice";
      $("shareScreen").disabled = true;
      $("callStatus").textContent = "Not connected";
      return;
    }
    localStream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true, noiseSuppression:true}, video:false});
    for (const id of peers.keys()) await sendOffer(id);
    $("joinVoice").textContent = "Leave Voice";
    $("shareScreen").disabled = false;
    $("callStatus").textContent = "Voice connected · microphone on";
  } catch (error) {
    alert("Microphone access failed. Allow microphone permission and use HTTPS or localhost.");
  }
});

$("muteBtn").addEventListener("click", () => {
  if (!localStream) return;
  muted = !muted;
  localStream.getAudioTracks().forEach(track => track.enabled = !muted);
  $("muteBtn").textContent = muted ? "×" : "♩";
  $("callStatus").textContent = muted ? "Microphone muted" : "Voice connected · microphone on";
});

async function stopScreen() {
  if (!screenStream) return;
  screenStream.getTracks().forEach(track => track.stop());
  screenStream = null;
  for (const pc of peers.values()) {
    const sender = pc.getSenders().find(item => item.track?.kind === "video");
    if (sender) await sender.replaceTrack(null).catch(console.warn);
  }
  $("shareScreen").textContent = "▣  Share Screen";
  $("callStatus").textContent = localStream ? "Voice connected" : "Not connected";
}
$("shareScreen").addEventListener("click", async () => {
  try {
    if (screenStream) return stopScreen();
    screenStream = await navigator.mediaDevices.getDisplayMedia({video:{frameRate:15}, audio:false});
    const track = screenStream.getVideoTracks()[0];
    for (const pc of peers.values()) {
      const sender = pc.getSenders().find(item => item.track?.kind === "video");
      if (sender) await sender.replaceTrack(track);
      else pc.addTrack(track, new MediaStream([track]));
    }
    $("shareScreen").textContent = "Stop Sharing";
    $("callStatus").textContent = "Sharing your screen";
    track.onended = stopScreen;
  } catch (error) {
    screenStream = null;
    if (error.name !== "NotAllowedError") alert("Screen sharing needs browser permission and HTTPS or localhost.");
  }
});
