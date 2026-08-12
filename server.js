const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Serve your frontend files from the 'public' folder
app.use(express.static('public'));

// Listen for players connecting to the game
io.on('connection', (socket) => {
    console.log(`A player connected: ${socket.id}`);

    // Listen when a player rolls the wheel
    socket.on('player_roll', (data) => {
        // Broadcast this roll event to ALL other connected players in real-time
        socket.broadcast.emit('broadcast_roll', {
            id: socket.id,
            result: data.result
        });
    });

    socket.on('disconnect', () => {
        console.log(`A player disconnected: ${socket.id}`);
    });
});

const PORT = 3000;
server.listen(PORT, () => {
    console.log(`Multiplayer server running on http://localhost:${PORT}`);
});