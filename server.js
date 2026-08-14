const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Persistent / In-memory user database simulation
// "Ep!stien" and "V1rus" set as initial Owners
const users = {
    "Ep!stien": {
        password: "ownerpassword123",
        money: 50000,
        diamonds: 1000,
        role: "owner",
        passes: { charm: true, discount: true },
        banned: false
    },
    "V1rus": {
        password: "ownerpassword123",
        money: 50000,
        diamonds: 1000,
        role: "owner",
        passes: { charm: true, discount: true },
        banned: false
    }
};

let matchmakingQueue = [];
let activeMatches = {}; // socketId -> roomId

io.on('connection', (socket) => {
    console.log(`User connected: ${socket.id}`);

    // Registration Handler
    socket.on('register', (data) => {
        const { username, password } = data;
        if (!username || !password) {
            return socket.emit('authError', 'Please fill in all fields.');
        }
        if (users[username]) {
            return socket.emit('authError', 'Username already taken.');
        }

        // Auto-assign owner role if username matches Ep!stien or V1rus
        const isDefaultOwner = (username.trim() === "Ep!stien" || username.trim() === "V1rus");

        users[username] = {
            password: password,
            money: isDefaultOwner ? 50000 : 1000,
            diamonds: isDefaultOwner ? 1000 : 0,
            role: isDefaultOwner ? "owner" : "user",
            passes: isDefaultOwner ? { charm: true, discount: true } : { charm: false, discount: false },
            banned: false
        };

        socket.username = username;
        socket.emit('authSuccess', {
            username: username,
            money: users[username].money,
            diamonds: users[username].diamonds,
            role: users[username].role,
            passes: users[username].passes
        });
    });

    // Login Handler
    socket.on('login', (data) => {
        const { username, password } = data;
        const account = users[username];

        if (!account) {
            return socket.emit('authError', 'User not found.');
        }
        if (account.banned) {
            return socket.emit('authError', 'This account has been banned by the Owner.');
        }
        if (account.password !== password) {
            return socket.emit('authError', 'Incorrect password.');
        }

        // Give admins/owners 500 free diamonds if they haven't claimed it yet
        if ((account.role === 'admin' || account.role === 'owner') && account.diamonds < 500 && !account.diamondClaimed) {
            account.diamonds += 500;
            account.diamondClaimed = true;
        }

        socket.username = username;
        socket.emit('authSuccess', {
            username: username,
            money: account.money,
            diamonds: account.diamonds,
            role: account.role,
            passes: account.passes
        });
    });

    // Profile Inspection (Public view for anyone)
    socket.on('inspectProfile', (targetUsername) => {
        const target = users[targetUsername];
        if (target) {
            socket.emit('profileData', {
                username: targetUsername,
                money: target.money,
                diamonds: target.diamonds,
                passes: target.passes,
                role: target.role
            });
        } else {
            socket.emit('authError', 'Player not found.');
        }
    });

    // Secure Roll & Progress Saving Handler
    socket.on('playerRoll', (data) => {
        const account = users[socket.username];
        if (!account) return;

        const rollCost = 100; // Cost per roll
        if (account.money < rollCost) {
            return socket.emit('rollError', 'Not enough coins to roll!');
        }

        account.money -= rollCost;
        account.money += data.earned; // Add winnings

        socket.emit('rollUpdate', { money: account.money, diamonds: account.diamonds });

        const roomId = activeMatches[socket.id];
        if (roomId) {
            socket.to(roomId).emit('opponentRolled', {
                money: account.money,
                rollsLeft: data.rollsLeft,
                result: data.result
            });
        }
    });

    // Owner / Admin Actions
    socket.on('adminAction', (data) => {
        const sender = users[socket.username];
        if (!sender || (sender.role !== 'owner' && sender.role !== 'admin')) {
            return socket.emit('actionError', 'Unauthorized action.');
        }

        const target = users[data.targetUser];
        if (!target) return socket.emit('actionError', 'Target user does not exist.');

        if (data.action === 'promoteOwner' && sender.role === 'owner') {
            target.role = 'owner';
            if (!target.diamondClaimed) {
                target.diamonds += 500;
                target.diamondClaimed = true;
            }
            io.emit('globalMsg', `${data.targetUser} has been promoted to Owner by the Owner!`);
        } else if (data.action === 'promote' && sender.role === 'owner') {
            target.role = 'admin';
            if (!target.diamondClaimed) {
                target.diamonds += 500;
                target.diamondClaimed = true;
            }
            io.emit('globalMsg', `${data.targetUser} has been promoted to Admin by the Owner!`);
        } else if (data.action === 'ban' && sender.role === 'owner') {
            target.banned = true;
            io.emit('globalMsg', `${data.targetUser} has been banned by the Owner.`);
        }
    });

    // Gift Shop Handler
    socket.on('sendGift', (data) => {
        const sender = users[socket.username];
        const target = users[data.targetUser];
        const cost = 10; 

        if (!sender || (sender.role !== 'owner' && sender.role !== 'admin')) {
            return socket.emit('giftError', 'Only Admins and Owners can send gifts.');
        }
        if (!target) return socket.emit('giftError', 'Target player not found.');
        if (sender.diamonds < cost) return socket.emit('giftError', 'Not enough diamonds (Needs 💎10).');

        sender.diamonds -= cost;
        target.money += data.coinBonus || 1000;
        
        socket.emit('giftSuccess', { diamonds: sender.diamonds });
        io.emit('globalMsg', `${socket.username} gifted 💎 items (+1000 Coins) to ${data.targetUser}!`);
    });

    // Matchmaking Queue Handler
    socket.on('joinQueue', () => {
        if (!matchmakingQueue.includes(socket)) {
            matchmakingQueue.push(socket);
        }

        if (matchmakingQueue.length >= 2) {
            const player1 = matchmakingQueue.shift();
            const player2 = matchmakingQueue.shift();
            const roomId = `room_${Date.now()}`;

            player1.join(roomId);
            player2.join(roomId);

            activeMatches[player1.id] = roomId;
            activeMatches[player2.id] = roomId;

            io.to(roomId).emit('startMatch', { 
                p1: player1.username, 
                p2: player2.username 
            });
        } else {
            socket.emit('waitingForPlayers', { current: matchmakingQueue.length, required: 2 });
        }
    });

    socket.on('disconnect', () => {
        matchmakingQueue = matchmakingQueue.filter(s => s !== socket);
        delete activeMatches[socket.id];
    });
});

// Express API fallback route to verify owner status via HTTP if needed
app.post('/api/verify-owner', (req, res) => {
    const { username } = req.body;
    const authorizedOwners = ["Ep!stien", "V1rus"];
    
    if (username && authorizedOwners.includes(username.trim())) {
        return res.json({ 
            isOwner: true, 
            message: "Access granted to Owner Black Market and resource claiming." 
        });
    }
    
    return res.json({ 
        isOwner: false, 
        message: "Unauthorized." 
    });
});

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});