
const socket = io();
const $ = id => document.getElementById(id);

let username = "Player";
let room = "general";
let localStream = null;
let screenStream = null;
let muted = false;
let joined = false;

const peers = new Map();
const pendingCandidates = new Map();

const config = {
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }]
};

function initials(name) {
  return (name || "?").trim().charAt(0).toUpperCase();
}

function scrollBottom() {
  $("messages").scrollTop = $("messages").scrollHeight;
}

function addSystem(message) {
  const el = document.createElement("div");
  el.className = "system-message";
  el.textContent = message;
  $("messages").appendChild(el);
  scrollBottom();
}

function addMessage(msg) {
  const empty = $("messages").querySelector(".empty-hint");
  if (empty) empty.remove();

  const row = document.createElement("div");
  row.className = "message";

  const avatar = document.createElement("div");
  avatar.className = "avatar";
  avatar.textContent = initials(msg.username);

  const body = document.createElement("div");
  body.className = "message-body";

  const head = document.createElement("div");
  head.className = "message-head";

  const name = document.createElement("b");
  name.textContent = msg.username;

  const time = document.createElement("time");
  time.textContent = new Date(msg.time).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit"
  });

  const text = document.createElement("div");
  text.className = "message-text";
  text.textContent = msg.text;

  head.append(name, time);
  body.append(head, text);
  row.append(avatar, body);

  $("messages").appendChild(row);
  scrollBottom();
}

function renderMembers(users) {
  $("memberList").replaceChildren();
  $("memberCount").textContent = users.length;

  users.forEach(user => {
    const el = document.createElement("div");
    el.className = "member";

    const avatar = document.createElement("div");
    avatar.className = "avatar";
    avatar.textContent = initials(user.username);

    const name = document.createElement("span");
    name.textContent = user.username;

    el.append(avatar, name);
    $("memberList").appendChild(el);
  });
}

function clearMessages() {
  $("messages").replaceChildren();

  const divider = document.createElement("div");
  divider.className = "day-divider";

  const label = document.createElement("span");
  label.textContent = "YOUR COMMUNITY STARTS HERE";

  divider.appendChild(label);
  $("messages").appendChild(divider);

  const hint = document.createElement("div");
  hint.className = "empty-hint";
  hint.textContent = `Send the first message in #${room}.`;

  $("messages").appendChild(hint);
}

function sendSignal(event, to, payload = {}) {
  socket.emit(event, { to, ...payload });
}

async function makePeer(id, initiate = false) {
  if (peers.has(id)) return peers.get(id);

  const pc = new RTCPeerConnection(config);
  peers.set(id, pc);

  if (localStream) {
    localStream.getTracks().forEach(track => {
      pc.addTrack(track, localStream);
    });
  }

  if (screenStream) {
    screenStream.getTracks().forEach(track => {
      pc.addTrack(track, screenStream);
    });
  }

  pc.onicecandidate = event => {
    if (event.candidate) {
      sendSignal("rtc-ice", id, {
        candidate: event.candidate
      });
    }
  };

  pc.ontrack = event => {
    let video = document.getElementById("remote-" + id);

    if (!video) {
      video = document.createElement("video");
      video.id = "remote-" + id;
      video.autoplay = true;
      video.playsInline = true;
      $("remoteMedia").appendChild(video);
    }

    video.srcObject = event.streams[0];
  };

  pc.onconnectionstatechange = () => {
    if (["failed", "closed"].includes(pc.connectionState)) {
      closePeer(id);
    }
  };

  if (initiate) {
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    sendSignal("rtc-offer", id, {
      description: pc.localDescription
    });
  }

  return pc;
}

function closePeer(id) {
  const pc = peers.get(id);

  if (pc) pc.close();

  peers.delete(id);
  pendingCandidates.delete(id);

  const video = document.getElementById("remote-" + id);
  if (video) video.remove();
}

socket.on("connect", () => {
  if (joined) {
    socket.emit("join-room", { username, room });
  }
});

socket.on("room-state", ({ users }) => {
  renderMembers(users);

  users
    .filter(user => user.id !== socket.id)
    .forEach(user => makePeer(user.id, true));
});

socket.on("user-joined", user => {
  addSystem(`${user.username} joined the room.`);
});

socket.on("user-left", user => {
  closePeer(user.id);
  addSystem(`${user.username} left the room.`);
});

socket.on("system-message", addSystem);
socket.on("chat-message", addMessage);

socket.on("rtc-offer", async ({ from, description }) => {
  try {
    const pc = await makePeer(from);

    await pc.setRemoteDescription(description);

    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);

    sendSignal("rtc-answer", from, {
      description: pc.localDescription
    });

    const candidates = pendingCandidates.get(from) || [];

    for (const candidate of candidates) {
      await pc.addIceCandidate(candidate);
    }

    pendingCandidates.delete(from);
  } catch (error) {
    console.error("Offer error:", error);
  }
});

socket.on("rtc-answer", async ({ from, description }) => {
  try {
    const pc = peers.get(from);
    if (!pc) return;

    await pc.setRemoteDescription(description);

    const candidates = pendingCandidates.get(from) || [];

    for (const candidate of candidates) {
      await pc.addIceCandidate(candidate);
    }

    pendingCandidates.delete(from);
  } catch (error) {
    console.error("Answer error:", error);
  }
});

socket.on("rtc-ice", async ({ from, candidate }) => {
  try {
    const pc = peers.get(from);
    if (!pc) return;

    if (pc.remoteDescription) {
      await pc.addIceCandidate(candidate);
    } else {
      if (!pendingCandidates.has(from)) {
        pendingCandidates.set(from, []);
      }

      pendingCandidates.get(from).push(candidate);
    }
  } catch (error) {
    console.error("ICE error:", error);
  }
});

function switchChannel(nextRoom) {
  if (!nextRoom || nextRoom === room || !joined) return;

  room = nextRoom;

  $("roomTitle").textContent = room;
  $("messageInput").placeholder = `Message #${room}`;

  document.querySelectorAll(".channel[data-room]").forEach(channel => {
    channel.classList.toggle(
      "active",
      channel.dataset.room === room
    );
  });

  clearMessages();

  socket.emit("join-room", { username, room });
}

document.querySelectorAll(".channel[data-room]").forEach(channel => {
  channel.addEventListener("click", () => {
    switchChannel(channel.dataset.room);
  });
});

$("joinForm").addEventListener("submit", event => {
  event.preventDefault();

  username = $("username").value.trim().slice(0, 24) || "Player";
  room = $("roomName").value.trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "")
    .slice(0, 32) || "general";

  joined = true;

  $("profileName").textContent = username;
  $("roomTitle").textContent = room;
  $("messageInput").placeholder = `Message #${room}`;

  $("joinModal").classList.add("hidden");

  document.querySelectorAll(".channel[data-room]").forEach(channel => {
    channel.classList.toggle("active", channel.dataset.room === room);
  });

  clearMessages();

  socket.emit("join-room", { username, room });
});

$("messageForm").addEventListener("submit", event => {
  event.preventDefault();

  const input = $("messageInput");
  const value = input.value.trim();

  if (value && joined) {
    socket.emit("chat-message", value);
    input.value = "";
  }
});

async function createOffersForPeers() {
  for (const [id, pc] of peers) {
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    sendSignal("rtc-offer", id, {
      description: pc.localDescription
    });
  }
}

$("joinVoice").addEventListener("click", async () => {
  try {
    if (localStream) {
      stopVoice();
      return;
    }

    localStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      },
      video: false
    });

    for (const [id, pc] of peers) {
      localStream.getTracks().forEach(track => {
        pc.addTrack(track, localStream);
      });

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      sendSignal("rtc-offer", id, {
        description: pc.localDescription
      });
    }

    $("joinVoice").textContent = "Leave voice";
    $("shareScreen").disabled = false;
    $("callStatus").textContent = "Voice connected · microphone on";
    $("muteBtn").textContent = "🎙";

  } catch (error) {
    console.error(error);
    alert("Microphone access failed. Check browser permissions.");
  }
});

function stopVoice() {
  if (screenStream) stopScreen();

  if (localStream) {
    localStream.getTracks().forEach(track => track.stop());
    localStream = null;
  }

  for (const pc of peers.values()) {
    pc.getSenders().forEach(sender => {
      if (sender.track && sender.track.kind === "audio") {
        pc.removeTrack(sender);
      }
    });
  }

  muted = false;

  $("muteBtn").textContent = "🎙";
  $("joinVoice").textContent = "Join voice";
  $("shareScreen").disabled = true;
  $("callStatus").textContent = "Not connected";
}

$("muteBtn").addEventListener("click", () => {
  if (!localStream) return;

  muted = !muted;

  localStream.getAudioTracks().forEach(track => {
    track.enabled = !muted;
  });

  $("muteBtn").textContent = muted ? "🔇" : "🎙";

  $("callStatus").textContent = muted
    ? "Microphone muted"
    : "Voice connected · microphone on";
});

$("shareScreen").addEventListener("click", async () => {
  try {
    if (screenStream) {
      await stopScreen();
      return;
    }

    screenStream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: 15 },
      audio: false
    });

    const track = screenStream.getVideoTracks()[0];

    for (const [id, pc] of peers) {
      const sender = pc.getSenders().find(
        item => item.track && item.track.kind === "video"
      );

      if (sender) {
        await sender.replaceTrack(track);
      } else {
        pc.addTrack(track, new MediaStream([track]));
      }

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      sendSignal("rtc-offer", id, {
        description: pc.localDescription
      });
    }

    $("shareScreen").textContent = "Stop sharing";
    $("callStatus").textContent = "Sharing your screen";

    track.onended = () => stopScreen();

  } catch (error) {
    screenStream = null;

    if (error.name !== "NotAllowedError") {
      console.error(error);
      alert("Screen sharing failed. Check browser permissions.");
    }
  }
});

async function stopScreen() {
  if (!screenStream) return;

  const stream = screenStream;
  screenStream = null;

  stream.getTracks().forEach(track => track.stop());

  for (const pc of peers.values()) {
    const sender = pc.getSenders().find(
      item => item.track && item.track.kind === "video"
    );

    if (sender) {
      await sender.replaceTrack(null).catch(console.error);
    }
  }

  $("shareScreen").textContent = "▣ Share screen";
  $("callStatus").textContent = localStream
    ? "Voice connected"
    : "Not connected";
}

$("membersToggle").addEventListener("click", () => {
  $("membersPanel").classList.toggle("hidden");
});

const settingsButton = $("settingsBtn");

if (settingsButton) {
  settingsButton.addEventListener("click", () => {
    alert("Crystal Chat settings are coming soon!");
  });
}
