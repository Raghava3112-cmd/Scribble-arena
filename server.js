// server.js
// The game server. It does three things:
// 1. Serves the static HTML/CSS/JS files to players' browsers
// 2. Manages game rooms, rounds, turns, and scoring
// 3. Broadcasts drawing data in real-time to all players via WebSockets

import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
const server = createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
});

// Serve static files from /public
app.use(express.static(join(__dirname, 'public')));

const PORT = process.env.PORT || 3000;

// ============================================================
// WORD LIST — Words players will draw & guess
// ============================================================
const WORDS = [
  'apple', 'banana', 'guitar', 'airplane', 'elephant', 'pizza',
  'mountain', 'bicycle', 'umbrella', 'castle', 'dolphin', 'rocket',
  'snowman', 'butterfly', 'dinosaur', 'penguin', 'volcano', 'trophy',
  'rainbow', 'spider', 'dragon', 'lighthouse', 'octopus', 'pirate',
  'astronaut', 'waterfall', 'telescope', 'cactus', 'tornado', 'mermaid',
  'robot', 'fireworks', 'pyramid', 'treasure', 'surfing', 'parachute',
  'skateboard', 'campfire', 'jellyfish', 'windmill', 'anchor', 'compass',
  'hamster', 'mushroom', 'peacock', 'satellite', 'submarine', 'unicorn',
  'wizard', 'zombie', 'igloo', 'kangaroo', 'lollipop', 'ninja',
  'owl', 'scarecrow', 'trampoline', 'violin', 'whale', 'xylophone',
  'balloon', 'crown', 'diamond', 'feather', 'glasses', 'helicopter',
  'icecream', 'jungle', 'kite', 'lamp', 'magnet', 'necklace',
  'popcorn', 'queen', 'rainbow', 'sword', 'tent', 'ukulele',
  'vacuum', 'waffle', 'bridge', 'camera', 'drum', 'earth',
  'flag', 'globe', 'hat', 'island', 'jar', 'key',
  'ladder', 'mirror', 'notebook', 'orange', 'piano', 'ring',
  'star', 'tree', 'vase', 'watch', 'boat', 'cloud',
  'flower', 'heart', 'moon', 'sun', 'house', 'cat',
  'dog', 'fish', 'bird', 'horse', 'lion', 'tiger',
  'snake', 'frog', 'bear', 'monkey', 'panda', 'giraffe',
];

// ============================================================
// GAME STATE — In-memory storage for all rooms
// ============================================================
const rooms = new Map();

// Generate a random 6-char room code
function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

// Pick N random words from the word list
function getRandomWords(count = 3) {
  const shuffled = [...WORDS].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, count);
}

// Generate a hint string: "_ _ _ _ _" with length info
function getWordHint(word) {
  return word.split('').map((ch) => (ch === ' ' ? '  ' : '_')).join(' ');
}

// Create a fresh room state
function createRoom(code, hostId, hostName) {
  return {
    code,
    players: [],
    state: 'lobby', // 'lobby' | 'choosing' | 'drawing' | 'roundEnd' | 'gameOver'
    currentDrawerIndex: -1,
    currentWord: null,
    wordChoices: [],
    round: 0,
    maxRounds: 3,
    drawTime: 80, // seconds per turn
    timer: null,
    timeLeft: 0,
    drawingData: [], // stores stroke history for late-joiners
    guessedPlayers: new Set(), // who already guessed correctly this turn
    revealedLetters: new Set(), // indices of revealed hint letters
  };
}

// ============================================================
// GAME LOGIC FUNCTIONS
// ============================================================

function startNextTurn(room) {
  // Move to next drawer
  room.currentDrawerIndex++;

  // If we've gone through all players, that's a new round
  if (room.currentDrawerIndex >= room.players.length) {
    room.currentDrawerIndex = 0;
    room.round++;
  }

  // Check if game is over
  if (room.round >= room.maxRounds) {
    endGame(room);
    return;
  }

  // Prepare word choices for the drawer
  room.state = 'choosing';
  room.wordChoices = getRandomWords(3);
  room.currentWord = null;
  room.drawingData = [];
  room.guessedPlayers = new Set();
  room.revealedLetters = new Set();

  const drawer = room.players[room.currentDrawerIndex];

  // Tell everyone who's drawing
  io.to(room.code).emit('turn_start', {
    drawerId: drawer.id,
    drawerName: drawer.name,
    round: room.round + 1,
    maxRounds: room.maxRounds,
  });

  // Send word choices ONLY to the drawer
  io.to(drawer.id).emit('choose_word', {
    words: room.wordChoices,
  });

  // Auto-select a word if drawer doesn't choose within 15 seconds
  room.timer = setTimeout(() => {
    if (room.state === 'choosing') {
      const autoWord = room.wordChoices[Math.floor(Math.random() * room.wordChoices.length)];
      selectWord(room, autoWord);
    }
  }, 15000);
}

function selectWord(room, word) {
  clearTimeout(room.timer);
  room.currentWord = word.toLowerCase();
  room.state = 'drawing';
  room.timeLeft = room.drawTime;

  const drawer = room.players[room.currentDrawerIndex];

  // Tell the drawer the word
  io.to(drawer.id).emit('word_selected', { word: room.currentWord });

  // Tell everyone else the hint (underscores)
  const hint = getWordHint(room.currentWord);
  room.players.forEach((p) => {
    if (p.id !== drawer.id) {
      io.to(p.id).emit('word_hint', { hint, length: room.currentWord.length });
    }
  });

  // Start countdown timer
  io.to(room.code).emit('timer_update', { timeLeft: room.timeLeft });

  room.timer = setInterval(() => {
    room.timeLeft--;

    // Reveal a letter at certain time thresholds
    if (room.currentWord) {
      const wordLen = room.currentWord.length;
      const totalTime = room.drawTime;
      const elapsed = totalTime - room.timeLeft;

      // Reveal first letter at 33%, second at 66%
      if (elapsed === Math.floor(totalTime * 0.33) && wordLen > 2) {
        revealLetter(room);
      }
      if (elapsed === Math.floor(totalTime * 0.66) && wordLen > 4) {
        revealLetter(room);
      }
    }

    io.to(room.code).emit('timer_update', { timeLeft: room.timeLeft });

    if (room.timeLeft <= 0) {
      endTurn(room, false);
    }
  }, 1000);
}

function revealLetter(room) {
  if (!room.currentWord) return;
  const indices = [];
  for (let i = 0; i < room.currentWord.length; i++) {
    if (!room.revealedLetters.has(i) && room.currentWord[i] !== ' ') {
      indices.push(i);
    }
  }
  if (indices.length === 0) return;
  const idx = indices[Math.floor(Math.random() * indices.length)];
  room.revealedLetters.add(idx);

  // Build updated hint
  const hint = room.currentWord
    .split('')
    .map((ch, i) => {
      if (ch === ' ') return '  ';
      if (room.revealedLetters.has(i)) return ch;
      return '_';
    })
    .join(' ');

  const drawer = room.players[room.currentDrawerIndex];
  room.players.forEach((p) => {
    if (p.id !== drawer.id && !room.guessedPlayers.has(p.id)) {
      io.to(p.id).emit('word_hint', { hint, length: room.currentWord.length });
    }
  });
}

function endTurn(room, allGuessed) {
  clearInterval(room.timer);
  room.state = 'roundEnd';

  io.to(room.code).emit('turn_end', {
    word: room.currentWord,
    scores: room.players.map((p) => ({ id: p.id, name: p.name, score: p.score, avatar: p.avatar })),
  });

  // Wait 4 seconds, then start next turn
  room.timer = setTimeout(() => {
    startNextTurn(room);
  }, 4000);
}

function endGame(room) {
  clearInterval(room.timer);
  room.state = 'gameOver';

  const sortedPlayers = [...room.players].sort((a, b) => b.score - a.score);

  io.to(room.code).emit('game_over', {
    players: sortedPlayers.map((p) => ({ id: p.id, name: p.name, score: p.score, avatar: p.avatar })),
  });
}

// ============================================================
// AVATAR SYSTEM — Unique colors for each player
// ============================================================
const AVATAR_COLORS = [
  '#6366f1', '#a855f7', '#ec4899', '#f43f5e',
  '#f59e0b', '#22c55e', '#06b6d4', '#3b82f6',
  '#8b5cf6', '#14b8a6', '#f97316', '#84cc16',
];

function getAvatarColor(index) {
  return AVATAR_COLORS[index % AVATAR_COLORS.length];
}

// ============================================================
// SOCKET.IO — Handle player connections and game events
// ============================================================

io.on('connection', (socket) => {
  console.log(`⚡ Player connected: ${socket.id}`);

  let currentRoom = null;
  let playerName = null;

  // ---- CREATE ROOM ----
  socket.on('create_room', ({ name }, callback) => {
    const code = generateRoomCode();
    const room = createRoom(code, socket.id, name);
    const avatar = getAvatarColor(0);

    room.players.push({ id: socket.id, name, score: 0, avatar });
    rooms.set(code, room);

    socket.join(code);
    currentRoom = code;
    playerName = name;

    callback({ success: true, code, playerId: socket.id, avatar });

    io.to(code).emit('players_update', {
      players: room.players.map((p) => ({ id: p.id, name: p.name, score: p.score, avatar: p.avatar })),
    });

    console.log(`🏠 Room ${code} created by ${name}`);
  });

  // ---- JOIN ROOM ----
  socket.on('join_room', ({ name, code }, callback) => {
    const roomCode = code.toUpperCase().trim();
    const room = rooms.get(roomCode);

    if (!room) {
      callback({ success: false, error: 'Room not found. Check the code and try again.' });
      return;
    }

    if (room.players.length >= 12) {
      callback({ success: false, error: 'Room is full (max 12 players).' });
      return;
    }

    const avatar = getAvatarColor(room.players.length);
    room.players.push({ id: socket.id, name, score: 0, avatar });

    socket.join(roomCode);
    currentRoom = roomCode;
    playerName = name;

    callback({
      success: true,
      code: roomCode,
      playerId: socket.id,
      avatar,
      gameState: room.state,
    });

    io.to(roomCode).emit('players_update', {
      players: room.players.map((p) => ({ id: p.id, name: p.name, score: p.score, avatar: p.avatar })),
    });

    // Send chat notification
    io.to(roomCode).emit('chat_message', {
      type: 'system',
      message: `${name} joined the room!`,
    });

    // If game is in progress, send current drawing data to the new player
    if (room.state === 'drawing' && room.drawingData.length > 0) {
      socket.emit('drawing_history', { strokes: room.drawingData });
    }

    console.log(`👤 ${name} joined room ${roomCode}`);
  });

  // ---- START GAME ----
  socket.on('start_game', () => {
    if (!currentRoom) return;
    const room = rooms.get(currentRoom);
    if (!room || room.state !== 'lobby') return;
    if (room.players.length < 2) {
      socket.emit('chat_message', { type: 'system', message: 'Need at least 2 players to start!' });
      return;
    }

    // Check if this player is the host (first player)
    if (room.players[0].id !== socket.id) {
      socket.emit('chat_message', { type: 'system', message: 'Only the host can start the game!' });
      return;
    }

    room.round = 0;
    room.currentDrawerIndex = -1;
    room.players.forEach((p) => (p.score = 0));

    io.to(currentRoom).emit('game_started');
    startNextTurn(room);

    console.log(`🎮 Game started in room ${currentRoom}`);
  });

  // ---- CHOOSE WORD ----
  socket.on('word_chosen', ({ word }) => {
    if (!currentRoom) return;
    const room = rooms.get(currentRoom);
    if (!room || room.state !== 'choosing') return;

    const drawer = room.players[room.currentDrawerIndex];
    if (drawer.id !== socket.id) return;

    selectWord(room, word);
  });

  // ---- DRAWING EVENTS ----
  // These are broadcast to ALL players in the room except the sender

  socket.on('draw_start', (data) => {
    if (!currentRoom) return;
    const room = rooms.get(currentRoom);
    if (!room || room.state !== 'drawing') return;

    const drawer = room.players[room.currentDrawerIndex];
    if (drawer.id !== socket.id) return;

    room.drawingData.push({ type: 'start', ...data });
    socket.to(currentRoom).emit('draw_start', data);
  });

  socket.on('draw_move', (data) => {
    if (!currentRoom) return;
    const room = rooms.get(currentRoom);
    if (!room || room.state !== 'drawing') return;

    const drawer = room.players[room.currentDrawerIndex];
    if (drawer.id !== socket.id) return;

    room.drawingData.push({ type: 'move', ...data });
    socket.to(currentRoom).emit('draw_move', data);
  });

  socket.on('draw_end', () => {
    if (!currentRoom) return;
    const room = rooms.get(currentRoom);
    if (!room || room.state !== 'drawing') return;

    room.drawingData.push({ type: 'end' });
    socket.to(currentRoom).emit('draw_end');
  });

  socket.on('canvas_clear', () => {
    if (!currentRoom) return;
    const room = rooms.get(currentRoom);
    if (!room) return;

    const drawer = room.players[room.currentDrawerIndex];
    if (drawer && drawer.id !== socket.id) return;

    room.drawingData = [];
    socket.to(currentRoom).emit('canvas_clear');
  });

  socket.on('canvas_undo', () => {
    if (!currentRoom) return;
    const room = rooms.get(currentRoom);
    if (!room) return;

    // Remove the last stroke from history
    let removed = 0;
    for (let i = room.drawingData.length - 1; i >= 0; i--) {
      const item = room.drawingData[i];
      room.drawingData.pop();
      if (item.type === 'start') break;
    }

    // Send full redraw
    socket.to(currentRoom).emit('canvas_clear');
    socket.to(currentRoom).emit('drawing_history', { strokes: room.drawingData });
  });

  // ---- CHAT / GUESSING ----
  socket.on('chat_message', ({ message }) => {
    if (!currentRoom) return;
    const room = rooms.get(currentRoom);
    if (!room) return;

    const player = room.players.find((p) => p.id === socket.id);
    if (!player) return;

    // If the game is in drawing state and this player hasn't guessed yet
    if (room.state === 'drawing' && room.currentWord) {
      const drawer = room.players[room.currentDrawerIndex];

      // Drawer can't guess
      if (drawer.id === socket.id) {
        // Don't let the drawer accidentally reveal the word
        return;
      }

      // Already guessed — don't show their messages to others
      if (room.guessedPlayers.has(socket.id)) {
        socket.emit('chat_message', {
          type: 'system',
          message: 'You already guessed correctly!',
        });
        return;
      }

      const guess = message.trim().toLowerCase();
      const word = room.currentWord.toLowerCase();

      // CORRECT GUESS!
      if (guess === word) {
        room.guessedPlayers.add(socket.id);

        // Score calculation: more points for guessing earlier
        const timeBonus = Math.floor((room.timeLeft / room.drawTime) * 300);
        const guessScore = 100 + timeBonus;
        const drawerScore = 50; // drawer gets points for each correct guess

        player.score += guessScore;
        drawer.score += drawerScore;

        io.to(room.code).emit('correct_guess', {
          playerId: socket.id,
          playerName: player.name,
          score: guessScore,
        });

        io.to(room.code).emit('players_update', {
          players: room.players.map((p) => ({ id: p.id, name: p.name, score: p.score, avatar: p.avatar })),
        });

        // Show the word to the guesser
        io.to(socket.id).emit('word_selected', { word: room.currentWord });

        // Check if everyone has guessed
        const nonDrawerPlayers = room.players.filter((p) => p.id !== drawer.id);
        if (room.guessedPlayers.size >= nonDrawerPlayers.length) {
          endTurn(room, true);
        }

        return;
      }

      // Close guess — word is similar
      if (word.includes(guess) || guess.includes(word)) {
        if (guess.length >= 3 && Math.abs(guess.length - word.length) <= 2) {
          socket.emit('chat_message', {
            type: 'close',
            message: `"${message}" is very close!`,
          });
        }
      }
    }

    // Normal chat message
    io.to(room.code).emit('chat_message', {
      type: 'player',
      playerId: socket.id,
      playerName: player.name,
      avatar: player.avatar,
      message,
    });
  });

  // ---- DISCONNECT ----
  socket.on('disconnect', () => {
    if (!currentRoom) return;
    const room = rooms.get(currentRoom);
    if (!room) return;

    const playerIndex = room.players.findIndex((p) => p.id === socket.id);
    if (playerIndex === -1) return;

    const player = room.players[playerIndex];
    room.players.splice(playerIndex, 1);

    io.to(currentRoom).emit('chat_message', {
      type: 'system',
      message: `${player.name} left the room.`,
    });

    io.to(currentRoom).emit('players_update', {
      players: room.players.map((p) => ({ id: p.id, name: p.name, score: p.score, avatar: p.avatar })),
    });

    // If the room is empty, delete it
    if (room.players.length === 0) {
      clearTimeout(room.timer);
      clearInterval(room.timer);
      rooms.delete(currentRoom);
      console.log(`🗑️ Room ${currentRoom} deleted (empty)`);
      return;
    }

    // If the drawer left during their turn, skip to next
    if (
      room.state === 'drawing' || room.state === 'choosing'
    ) {
      if (playerIndex === room.currentDrawerIndex || room.currentDrawerIndex >= room.players.length) {
        clearTimeout(room.timer);
        clearInterval(room.timer);
        room.currentDrawerIndex = Math.min(room.currentDrawerIndex, room.players.length) - 1;
        startNextTurn(room);
      } else if (playerIndex < room.currentDrawerIndex) {
        room.currentDrawerIndex--;
      }
    }

    console.log(`💤 ${player.name} disconnected from room ${currentRoom}`);
  });
});

// ============================================================
// START SERVER
// ============================================================
server.listen(PORT, () => {
  console.log(`\n🎨 Scribble Arena running at http://localhost:${PORT}\n`);
});
