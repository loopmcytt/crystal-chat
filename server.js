const express = require("express");
const http = require("http");
const path = require("path");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 1e6 });
const PORT = process.env.PORT || 3000;
const rooms = new Map();

app.use(express.static(path.join(__dirname, "public")));

function members(room) {
  return [...(rooms.get(room)?.values() || [])];
}

function leaveRoom(socket) {
  const room = socket.data.room;
  if (!room) return;
  const list = rooms.get(room);
  if (list) {
    list.delete(socket.id);
    socket.to(room).emit("user-left", { id: socket.id });
    if (!list.size) rooms.delete(room);
  }
  socket.leave(room);
  socket.data.room = null;
}

io.on("connection", socket => {
  socket.on("join-room", data => {
    const username = String(data?.username || "Player").trim().slice(0, 24) || "Player";
    const room = String(data?.room || "general").toLowerCase()
      .replace(/[^a-z0-9-]/g, "").slice(0, 32) || "general";
    if (socket.data.room === room) return;
    leaveRoom(socket);
    socket.data.username = username;
    socket.data.room = room;
    if (!rooms.has(room)) rooms.set(room, new Map());
    rooms.get(room).set(socket.id, { id: socket.id, username });
    socket.join(room);
    socket.emit("room-state", { users: members(room) });
    socket.to(room).emit("user-joined", { id: socket.id, username });
  });

  socket.on("chat-message", raw => {
    const room = socket.data.room;
    if (!room || typeof raw !== "string") return;
    const message = raw.trim().slice(0, 1500);
    if (!message) return;
    io.to(room).emit("chat-message", {
      id: socket.id, username: socket.data.username, text: message,
      time: new Date().toISOString()
    });
  });

  for (const event of ["rtc-offer", "rtc-answer", "rtc-ice"]) {
    socket.on(event, payload => {
      const target = io.sockets.sockets.get(payload?.to);
      if (!socket.data.room || !target || target.data.room !== socket.data.room) return;
      target.emit(event, { ...payload, from: socket.id });
    });
  }

  socket.on("disconnect", () => leaveRoom(socket));
});

server.listen(PORT, "0.0.0.0", () => console.log(`Crystal Chat running on port ${PORT}`));
