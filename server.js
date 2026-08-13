const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Serve static files from the public directory
app.use(express.static(path.join(__dirname, 'public')));

// In-memory database simulation (replace with MongoDB or SQL for production permanence)
const users = {}; // { username: { password, money, rollsLeft } }
let matchmakingQueue = [];
let activeMatches = {}; // socketId -> roomId

io.on('connection', (socket) => {
    console.log(`User connected: ${socket.id}`);

    // Registration Handler
    socket.on('register', (data) => {
        const { username, password } = data;
        if (users[username]) {
            socket.emit('authError', 'Username already taken.');
        } else {
            users[username] = {
                password: password,
                money: 1000,
                rollsLeft: 10
            };
            socket.username = username;
            socket.emit('authSuccess', {
                username: username,
                money: users[username].money,
                rollsLeft: users[username].rollsLeft
            });
            console.log(`User registered & logged in: ${username}`);
        }
    });

    // Login Handler
    socket.on('login', (data) => {
        const { username, password } = data;
        if (!users[username]) {
            socket.emit('authError', 'User not found. Please sign up.');
        } else if (users[username].password !== password) {
            socket.emit('authError', 'Incorrect password.');
        } else {
            socket.username = username;
            socket.emit('authSuccess', {
                username: username,
                money: users[username].money,
                rollsLeft: users[username].rollsLeft
            });
            console.log(`User logged in: ${username}`);
        }
    });

    // Multiplayer Matchmaking Queue Handler
    socket.on('joinQueue', () => {
        if (!matchmakingQueue.includes(socket)) {
            matchmakingQueue.push(socket);
            console.log(`Player entered queue: ${socket.id} (Queue size: ${matchmakingQueue.length})`);
        }

        // Check if we have at least 2 players to start a match
        if (matchmakingQueue.length >= 2) {
            const player1 = matchmakingQueue.shift();
            const player2 = matchmakingQueue.shift();
            const roomId = `room_${Date.now()}`;

            player1.join(roomId);
            player2.join(roomId);

            activeMatches[player1.id] = roomId;
            activeMatches[player2.id] = roomId;

            io.to(roomId).emit('startMatch', { roomId });
            console.log(`Match started in room: ${roomId} between ${player1.id} and ${player2.id}`);
        } else {
            socket.emit('waitingForPlayers', { current: matchmakingQueue.length, required: 2 });
        }
    });

    // Live Player Roll Actions inside Multiplayer
    socket.on('playerRollAction', (data) => {
        // Update user state if logged in
        if (socket.username && users[socket.username]) {
            users[socket.username].money = data.money;
            users[socket.username].rollsLeft = data.rollsLeft;
        }

        // Broadcast roll result to opponent in the same room
        const roomId = activeMatches[socket.id];
        if (roomId) {
            socket.to(roomId).emit('opponentRolled', {
                money: data.money,
                rollsLeft: data.rollsLeft,
                result: data.result
            });
        }
    });

    // Disconnect Handler
    socket.on('disconnect', () => {
        console.log(`User disconnected: ${socket.id}`);
        // Remove from queue if present
        matchmakingQueue = matchmakingQueue.filter(s => s !== socket);
        delete activeMatches[socket.id];
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});