# 🎨 Scribble Arena

A real-time multiplayer drawing and guessing game — just like Skribbl.io! Built with Node.js, Express, Socket.io, and vanilla HTML5 Canvas.

![Game Screenshot](https://img.shields.io/badge/Status-Live-brightgreen) ![Node.js](https://img.shields.io/badge/Node.js-18+-green) ![Socket.io](https://img.shields.io/badge/Socket.io-4.x-blue)

## ✨ Features

- 🎨 **Real-time Drawing Canvas** — 14 colors, 4 brush sizes, eraser, undo, clear
- 🔄 **Multiplayer Sync** — All strokes broadcast instantly via WebSocket
- 💬 **Chat & Guessing** — Type guesses in chat, get "close!" warnings for near-misses
- 🔤 **Progressive Hints** — Letters revealed at 33% and 66% of the timer
- 📊 **Scoring System** — Time-based scoring (faster guesses = more points)
- 🏠 **Room System** — Create/join rooms with 6-letter codes, up to 12 players
- 📱 **Touch Support** — Works on mobile devices
- 🌙 **Premium Dark UI** — Modern design with glassmorphism and animations

## 🚀 Quick Start

```bash
# Clone the repo
git clone https://github.com/YOUR_USERNAME/scribble-arena.git
cd scribble-arena

# Install dependencies
npm install

# Start the server
npm start
```

Open `http://localhost:3000` in your browser!

## 🎮 How to Play

1. **Create a room** — Enter your name and click "Create Room"
2. **Share the code** — Send the 6-letter room code to friends
3. **Friends join** — They enter the code and click "Join Room"
4. **Start the game** — The host clicks "Start Game"
5. **Draw & Guess** — Take turns drawing while others guess the word!

## 🛠️ Tech Stack

| Layer | Technology |
|-------|-----------|
| Server | Node.js + Express |
| Real-time | Socket.io (WebSockets) |
| Frontend | Vanilla HTML5, CSS3, JavaScript |
| Canvas | HTML5 Canvas API |
| Deployment | Render |

## 📁 Project Structure

```
scribble-arena/
├── server.js          # Game server (Express + Socket.io + game logic)
├── public/
│   └── index.html     # Complete frontend (HTML + CSS + JS)
├── package.json
└── .gitignore
```

## 🌐 Deployment

This app is ready to deploy on **Render**, **Railway**, **Fly.io**, or any Node.js hosting platform.

The server listens on `process.env.PORT` (defaults to 3000).

## 📄 License

MIT
