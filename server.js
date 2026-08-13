const express = require('express');
const http = http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static('public'));

// Database simulation for user accounts: { username: { password, money, rollsLeft } }
const users = {};
const activeSessions = {}; // socket.id -> username

let waitingPlayers = []; 
const matches = {};   
const MAX_PLAYERS = 5;

io.on('connection', (socket) => {
    console.log(`Connected: ${socket.id}`);

    // Handle account registration
    socket.on('register', (data) => {
        const { username, password } = data;
        if (!username || !password) {
            return socket.emit('authError', 'Username and password required.');
        }
        if (users[username]) {
            return socket.emit('authError', 'Username is already taken!');
        }

        // Create new account
        users[username] = { password, money: 0, rollsLeft: 10 };
        activeSessions[socket.id] = username;
        
        socket.emit('authSuccess', { username, money: 0, rollsLeft: 10 });
        console.log(`User registered and logged in: ${username}`);
    });

    // Handle login
    socket.on('login', (data) => {
        const { username, password } = data;
        if (!users[username] || users[username].password !== password) {
            return socket.emit('authError', 'Invalid username or password.');
        }

        activeSessions[socket.id] = username;
        socket.emit('authSuccess', { 
            username, 
            money: users[username].money, 
            rollsLeft: users[username].rollsLeft 
        });
        console.log(`User logged in: ${username}`);
    });

    // Enter matchmaking queue after successful login
    socket.on('joinQueue', () => {
        const username = activeSessions[socket.id];
        if (!username) return;

        socket.status = 'lobby';
        if (!waitingPlayers.includes(socket.id)) {
            waitingPlayers.push(socket.id);
        }

        if (waitingPlayers.length >= MAX_PLAYERS) {
            const matchPlayers = waitingPlayers.splice(0, MAX_PLAYERS);
            const matchId = 'match_' + Date.now();

            matches[matchId] = { players: {} };

            matchPlayers.forEach(id => {
                const playerSocket = io.sockets.sockets.get(id);
                if (playerSocket) {
                    const pName = activeSessions[id];
                    playerSocket.join(matchId);
                    playerSocket.status = 'in-match';
                    playerSocket.currentMatch = matchId;
                    
                    matches[matchId].players[id] = {
                        username: pName,
                        money: users[pName].money,
                        rollsLeft: users[pName].rollsLeft
                    };
                }
            });

            io.to(matchId).emit('startMatch', { matchId, players: matches[matchId].players });
        } else {
            socket.emit('waitingForPlayers', { current: waitingPlayers.length, required: MAX_PLAYERS });
        }
    });

    // Handle rolls inside match
    socket.on('playerRollAction', (data) => {
        const matchId = socket.currentMatch;
        const username = activeSessions[socket.id];
        if (matchId && matches[matchId] && matches[matchId].players[socket.id]) {
            matches[matchId].players[socket.id].money = data.money;
            matches[matchId].players[matchId].rollsLeft = data.rollsLeft;
            
            // Save data permanently to user profile
            if (users[username]) {
                users[username].money = data.money;
                users[username].rollsLeft = data.rollsLeft;
            }

            socket.to(matchId).emit('opponentRolled', data);
        }
    });

    socket.on('disconnect', () => {
        console.log(`Disconnected: ${socket.id}`);
        delete activeSessions[socket.id];
        waitingPlayers = waitingPlayers.filter(id => id !== socket.id);

        for (const matchId in matches) {
            if (matches[matchId].players[socket.id]) {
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