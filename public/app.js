const socket = io();
const $ = id => document.getElementById(id);
let username = "Player", room = "general", localStream = null, screenStream = null, muted = false;
const peers = new Map();
const config = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };

function initials(name){ return (name || "?").trim().charAt(0).toUpperCase(); }
function addSystem(text){
  const el=document.createElement("div"); el.className="system-message"; el.textContent=text; $("messages").appendChild(el); scrollBottom();
}
function scrollBottom(){ $("messages").scrollTop=$("messages").scrollHeight; }
function addMessage(msg){
  const empty=$("messages").querySelector(".empty-hint"); if(empty) empty.remove();
  const row=document.createElement("div"); row.className="message";
  const av=document.createElement("div"); av.className="avatar"; av.textContent=initials(msg.username);
  const body=document.createElement("div"); body.className="message-body";
  const head=document.createElement("div"); head.className="message-head";
  const who=document.createElement("b"); who.textContent=msg.username;
  const time=document.createElement("time"); time.textContent=new Date(msg.time).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"});
  const text=document.createElement("div"); text.className="message-text"; text.textContent=msg.text;
  head.append(who,time); body.append(head,text); row.append(av,body); $("messages").appendChild(row); scrollBottom();
}
function renderMembers(users){
  $("memberList").replaceChildren(); $("memberCount").textContent=users.length;
  users.forEach(u=>{const el=document.createElement("div");el.className="member";const av=document.createElement("div");av.className="avatar";av.textContent=initials(u.username);const n=document.createElement("span");n.textContent=u.username;el.append(av,n);$("memberList").append(el);});
}
function sendSignal(event,to,payload={}){socket.emit(event,{to,...payload});}
async function makePeer(id, initiate=false){
  if(peers.has(id)) return peers.get(id);
  const pc=new RTCPeerConnection(config); peers.set(id,pc);
  if(localStream) localStream.getTracks().forEach(t=>pc.addTrack(t,localStream));
  if(screenStream) screenStream.getVideoTracks().forEach(t=>pc.addTrack(t,screenStream));
  pc.onicecandidate=e=>{if(e.candidate)sendSignal("rtc-ice",id,{candidate:e.candidate});};
  pc.ontrack=e=>{
    let video=document.getElementById("remote-"+id);
    if(!video){video=document.createElement("video");video.id="remote-"+id;video.autoplay=true;video.playsInline=true;$("remoteMedia").appendChild(video);}
    video.srcObject=e.streams[0];
  };
  pc.onconnectionstatechange=()=>{if(["failed","closed","disconnected"].includes(pc.connectionState)) closePeer(id);};
  if(initiate){const offer=await pc.createOffer();await pc.setLocalDescription(offer);sendSignal("rtc-offer",id,{description:pc.localDescription});}
  return pc;
}
function closePeer(id){const pc=peers.get(id);if(pc)pc.close();peers.delete(id);const v=document.getElementById("remote-"+id);if(v)v.remove();}
socket.on("room-state",({users})=>{renderMembers(users);users.filter(u=>u.id!==socket.id).forEach(u=>makePeer(u.id,true));});
socket.on("user-joined",u=>{const users=[...Array.from($("memberList").children).map(x=>({username:x.lastChild.textContent})),u];renderMembers(users);});
socket.on("user-left",u=>{closePeer(u.id);addSystem(`${u.username} left the room.`);const remaining=Array.from($("memberList").children).filter(x=>x.lastChild.textContent!==u.username).map(x=>({username:x.lastChild.textContent}));renderMembers(remaining);});
socket.on("system-message",addSystem);
socket.on("chat-message",addMessage);
socket.on("rtc-offer",async({from,description})=>{const pc=await makePeer(from);await pc.setRemoteDescription(description);const answer=await pc.createAnswer();await pc.setLocalDescription(answer);sendSignal("rtc-answer",from,{description:pc.localDescription});});
socket.on("rtc-answer",async({from,description})=>{const pc=peers.get(from);if(pc)await pc.setRemoteDescription(description);});
socket.on("rtc-ice",async({from,candidate})=>{const pc=peers.get(from);if(pc)try{await pc.addIceCandidate(candidate);}catch(e){console.warn(e);}});
socket.on("share-state",({from,active})=>{if(!active){const v=document.getElementById("remote-"+from);if(v)v.remove();}});

$("joinForm").addEventListener("submit",e=>{
  e.preventDefault();username=$("username").value.trim().slice(0,24)||"Player";room=$("roomName").value.trim().toLowerCase().replace(/[^a-z0-9-]/g,"").slice(0,32)||"general";
  $("profileName").textContent=username;$("roomTitle").textContent=room;$("messageInput").placeholder=`Message #${room}`;$("joinModal").classList.add("hidden");
  socket.emit("join-room",{username,room});
});
$("messageForm").addEventListener("submit",e=>{e.preventDefault();const input=$("messageInput");const value=input.value.trim();if(value){socket.emit("chat-message",value);input.value="";}});
$("joinVoice").addEventListener("click",async()=>{
  try{
    if(localStream){stopVoice();return;}
    localStream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:false});
    for(const [id] of peers){const pc=peers.get(id);localStream.getTracks().forEach(t=>pc.addTrack(t,localStream));const offer=await pc.createOffer();await pc.setLocalDescription(offer);sendSignal("rtc-offer",id,{description:pc.localDescription});}
    $("joinVoice").textContent="Leave voice";$("shareScreen").disabled=false;$("callStatus").textContent="Voice connected · microphone on";$("muteBtn").textContent="🎙";
  }catch(err){alert("Could not access your microphone. Check browser permissions and use localhost or HTTPS.");}
});
function stopVoice(){
  if(localStream){localStream.getTracks().forEach(t=>t.stop());localStream=null;}
  if(screenStream)stopScreen();
  for(const [id,pc] of peers){pc.getSenders().forEach(s=>{if(s.track&&s.track.kind==="audio")pc.removeTrack(s);});}
  $("joinVoice").textContent="Join voice";$("shareScreen").disabled=true;$("callStatus").textContent="Not connected";
}
$("muteBtn").addEventListener("click",()=>{if(!localStream)return;muted=!muted;localStream.getAudioTracks().forEach(t=>t.enabled=!muted);$("muteBtn").textContent=muted?"🔇":"🎙";$("callStatus").textContent=muted?"Microphone muted":"Voice connected · microphone on";});
$("shareScreen").addEventListener("click",async()=>{
  try{
    if(screenStream){stopScreen();return;}
    screenStream=await navigator.mediaDevices.getDisplayMedia({video:{frameRate:15},audio:false});
    const track=screenStream.getVideoTracks()[0];
    for(const [id,pc] of peers){const sender=pc.getSenders().find(s=>s.track&&s.track.kind==="video");if(sender)await sender.replaceTrack(track);else pc.addTrack(track,new MediaStream([track]));const offer=await pc.createOffer();await pc.setLocalDescription(offer);sendSignal("rtc-offer",id,{description:pc.localDescription});}
    $("shareScreen").textContent="Stop sharing";$("callStatus").textContent="Sharing your screen";
    track.onended=stopScreen;
    socket.emit("share-state",{to:"",active:true});
  }catch(err){screenStream=null;if(err.name!=="NotAllowedError")alert("Screen sharing could not start. Use localhost or HTTPS and allow screen capture.");}
});
async function stopScreen(){
  if(!screenStream)return;
  screenStream.getTracks().forEach(t=>t.stop());screenStream=null;
  for(const [id,pc] of peers){const sender=pc.getSenders().find(s=>s.track&&s.track.kind==="video");if(sender){await sender.replaceTrack(null).catch(()=>{});}}
  $("shareScreen").textContent="▣ Share screen";$("callStatus").textContent=localStream?"Voice connected":"Not connected";
}
$("membersToggle").addEventListener("click",()=>$("membersPanel").classList.toggle("hidden"));
