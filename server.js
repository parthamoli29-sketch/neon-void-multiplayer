const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static('public'));

const players = {};

io.on('connection', (socket) => {
    console.log(`Player connected: ${socket.id}`);
    players[socket.id] = { money: 0, rollsLeft: 10 };

    io.emit('updatePlayers', players);

    socket.on('playerRollAction', (data) => {
        if (players[socket.id]) {
            players[socket.id].money = data.money;
            players[socket.id].rollsLeft = data.rollsLeft;
        }
        socket.broadcast.emit('opponentRolled', data);
    });

    socket.on('disconnect', () => {
        console.log(`Player disconnected: ${socket.id}`);
        delete players[socket.id];
        io.emit('updatePlayers', players);
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Multiplayer server running on http://localhost:${PORT}`);
});