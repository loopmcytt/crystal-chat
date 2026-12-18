const express = require("express");
const http = require("http");
const path = require("path");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 1e6 });
const PORT = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, "public")));

const rooms = new Map();
function roomUsers(room) {
  return [...(rooms.get(room) || new Map()).values()];
}

io.on("connection", socket => {
  socket.on("join-room", ({ room, username }) => {
    room = String(room || "lobby").trim().slice(0, 32) || "lobby";
    username = String(username || "Player").trim().slice(0, 24) || "Player";
    socket.data.room = room;
    socket.data.username = username;
    if (!rooms.has(room)) rooms.set(room, new Map());
    rooms.get(room).set(socket.id, { id: socket.id, username });
    socket.join(room);
    socket.emit("room-state", { users: roomUsers(room) });
    socket.to(room).emit("user-joined", { id: socket.id, username });
    socket.to(room).emit("system-message", `${username} joined #${room}`);
  });

  socket.on("chat-message", text => {
    const room = socket.data.room;
    if (!room || typeof text !== "string") return;
    const clean = text.trim().slice(0, 1500);
    if (!clean) return;
    io.to(room).emit("chat-message", {
      id: socket.id, username: socket.data.username,
      text: clean, time: new Date().toISOString()
    });
  });

  // WebRTC signaling: only relay within the sender's current room.
  for (const event of ["rtc-offer", "rtc-answer", "rtc-ice", "share-state"]) {
    socket.on(event, payload => {
      const room = socket.data.room;
      if (!room || !payload || !payload.to) return;
      const target = io.sockets.sockets.get(payload.to);
      if (!target || target.data.room !== room) return;
      target.emit(event, { ...payload, from: socket.id });
    });
  }

  socket.on("disconnect", () => {
    const room = socket.data.room;
    if (!room) return;
    const members = rooms.get(room);
    if (members) {
      members.delete(socket.id);
      socket.to(room).emit("user-left", { id: socket.id, username: socket.data.username });
      socket.to(room).emit("system-message", `${socket.data.username} left`);
      if (!members.size) rooms.delete(room);
    }
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Crystal Chat running at http://localhost:${PORT}`);
});