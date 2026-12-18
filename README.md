# Crystal Chat — lightweight starter

A small real-time community chat starter built with Node.js, Express, Socket.IO and browser WebRTC. It includes:
- Room-based text chat
- Online member list
- Microphone voice calling between room members
- Screen sharing to room members
- Mute and leave-voice controls
- Dark black/purple interface

## Run on Windows 11

1. Install **Node.js LTS** from https://nodejs.org (npm is included).
2. Extract this ZIP to a folder such as `C:\CrystalChat`.
3. Open that folder in File Explorer.
4. Click the address bar, type `powershell`, and press Enter.
5. Run these commands one at a time:

```powershell
npm install
npm start
```

6. Open http://localhost:3000 in Chrome or Edge.
7. Enter a display name and room name. Open the same address on another device on your Wi-Fi using the host PC's local IP address to test chat.

## Voice and screen sharing notes

- Microphone and screen capture work on `localhost` or on a properly configured HTTPS website.
- For other people to connect over the internet, the app needs to be deployed behind HTTPS and should use a TURN server for reliable WebRTC connections across restrictive networks.
- This starter uses a public STUN server and peer-to-peer mesh. It is intended for small test rooms, not large calls.
- Screen sharing sends the selected screen/window to connected peers. Use the browser's built-in picker and share only what you intend others to see.

## Important limitations

This is a working starter, not a production Discord replacement. It does not yet include accounts, password recovery, moderation, persistent message history, encrypted server-side storage, file uploads, push notifications, mobile apps, or a packaged Windows installer. Do not expose it publicly with private conversations until authentication, authorization, HTTPS, rate limits, abuse reporting, and secure deployment are added.

## Performance

The client is intentionally built with plain HTML/CSS/JavaScript rather than a large UI framework. Voice and screen sharing use more CPU/network than idle text chat; actual resource use depends on the number of participants, resolution, and device.
