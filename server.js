const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Serve static files (like your index.html)
app.use(express.static(__dirname));

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// State Management
let waitingQueue = [];
let activeRooms = {};

io.on('connection', (socket) => {
    console.log(`[+] Player connected: ${socket.id}`);

    // Handle 1v1 Queue
    socket.on('joinQueue', (userData) => {
        // Prevent duplicate queue entries
        if (waitingQueue.some(p => p.id === socket.id)) return;

        console.log(`[QUEUE] Player joined: ${socket.id}`);
        waitingQueue.push({ id: socket.id, socket: socket, name: userData?.username || 'Player' });

        // Matchmaking Logic (2 Players Found)
        if (waitingQueue.length >= 2) {
            const player1 = waitingQueue.shift();
            const player2 = waitingQueue.shift();

            const roomId = `room_${player1.id}_${player2.id}`;
            player1.socket.join(roomId);
            player2.socket.join(roomId);

            activeRooms[roomId] = {
                players: [player1.id, player2.id],
                scores: { [player1.id]: 0, [player2.id]: 0 }
            };

            // Notify both players
            io.to(roomId).emit('matchStart', {
                roomId: roomId,
                opponents: [player1.name, player2.name]
            });

            console.log(`[MATCH] Created room: ${roomId}`);
        }
    });

    // Handle Multiplayer Rolls
    socket.on('multiplayerRoll', (data) => {
        const { roomId, result, coinsWon } = data;
        if (activeRooms[roomId]) {
            // Broadcast roll result to opponent
            socket.to(roomId).emit('opponentRolled', {
                playerId: socket.id,
                result: result,
                coinsWon: coinsWon
            });
        }
    });

    // Handle Disconnection
    socket.on('disconnect', () => {
        console.log(`[-] Player disconnected: ${socket.id}`);
        waitingQueue = waitingQueue.filter(p => p.id !== socket.id);
        
        // Clean up rooms
        for (const [roomId, room] of Object.entries(activeRooms)) {
            if (room.players.includes(socket.id)) {
                io.to(roomId).emit('opponentLeft');
                delete activeRooms[roomId];
            }
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`\n=================================`);
    console.log(`🚀 NEON VOID SERVER LIVE ON PORT ${PORT}`);
    console.log(`👉 Open http://localhost:${PORT} in your browser`);
    console.log(`=================================\n`);
});