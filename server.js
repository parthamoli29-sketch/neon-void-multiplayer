const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static('public'));

let waitingPlayers = []; // Players sitting in the lobby queue
const matches = {};   // Active 5-player matches
const MAX_PLAYERS = 5;

io.on('connection', (socket) => {
    console.log(`Player connected to lobby: ${socket.id}`);
    
    socket.status = 'lobby';
    waitingPlayers.push(socket.id);

    // Check if we have enough players to start a 5-player match
    if (waitingPlayers.length >= MAX_PLAYERS) {
        const matchPlayers = waitingPlayers.splice(0, MAX_PLAYERS);
        const matchId = 'match_' + Date.now();

        matches[matchId] = {
            players: {}
        };

        matchPlayers.forEach(id => {
            const playerSocket = io.sockets.sockets.get(id);
            if (playerSocket) {
                playerSocket.join(matchId);
                playerSocket.status = 'in-match';
                playerSocket.currentMatch = matchId;
                
                // Initialize player stats for this match
                matches[matchId].players[id] = { money: 0, rollsLeft: 10 };
            }
        });

        // Tell everyone in this match to switch from lobby screen to game screen
        io.to(matchId).emit('startMatch', { matchId, players: matches[matchId].players });
        console.log(`Match started: ${matchId} with ${MAX_PLAYERS} players.`);
    } else {
        // Notify them they are waiting in queue
        socket.emit('waitingForPlayers', { current: waitingPlayers.length, required: MAX_PLAYERS });
    }

    // Handle rolling action inside the active match
    socket.on('playerRollAction', (data) => {
        const matchId = socket.currentMatch;
        if (matchId && matches[matchId] && matches[matchId].players[socket.id]) {
            matches[matchId].players[socket.id].money = data.money;
            matches[matchId].players[socket.id].rollsLeft = data.rollsLeft;
            
            socket.to(matchId).emit('opponentRolled', data);
        }
    });

    socket.on('disconnect', () => {
        console.log(`Player disconnected: ${socket.id}`);

        if (socket.status === 'lobby') {
            waitingPlayers = waitingPlayers.filter(id => id !== socket.id);
        } else if (socket.status === 'in-match') {
            const matchId = socket.currentMatch;
            if (matches[matchId]) {
                delete matches[matchId].players[socket.id];
                socket.to(matchId).emit('updateMatchPlayers', matches[matchId].players);

                if (Object.keys(matches[matchId].players).length === 0) {
                    delete matches[matchId];
                }
            }
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});