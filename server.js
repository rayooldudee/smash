const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = process.env.PORT || 3000;

const STAGE = {
  width: 1200,
  height: 700,
  floorY: 560,
  platform: {
    width: 360,
    height: 20,
    y: 400
  }
};

const GAME_CONSTANTS = {
  gravity: 2200,
  moveSpeed: 420,
  jumpForce: 900,
  airFriction: 0.92,
  groundFriction: 0.8,
  maxFallSpeed: 1800,
  attackDuration: 0.18,
  attackCooldown: 0.5,
  attackRadius: 80,
  attackKnockback: 750,
  attackVertical: 420,
  stocks: 3
};

const TICK_RATE = 60;
const SNAPSHOT_RATE = 20;

let nextPlayerId = 1;
const clients = new Map(); // socket -> session
const players = new Map(); // id -> player
const inputs = new Map(); // id -> latest input state

const server = http.createServer((req, res) => {
  let filePath = req.url === '/' ? '/index.html' : req.url;
  filePath = path.join(PUBLIC_DIR, filePath);

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }

    const ext = path.extname(filePath);
    const contentType = {
      '.html': 'text/html',
      '.css': 'text/css',
      '.js': 'text/javascript'
    }[ext] || 'application/octet-stream';

    res.writeHead(200, { 'Content-Type': contentType });
    res.end(data);
  });
});

server.on('upgrade', (req, socket) => {
  if (req.headers['upgrade'] !== 'websocket') {
    socket.end('HTTP/1.1 400 Bad Request');
    return;
  }

  const acceptKey = req.headers['sec-websocket-key'];
  if (!acceptKey) {
    socket.end('HTTP/1.1 400 Bad Request');
    return;
  }
  const hash = crypto
    .createHash('sha1')
    .update(acceptKey + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11', 'binary')
    .digest('base64');

  const responseHeaders = [
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    `Sec-WebSocket-Accept: ${hash}`
  ];

  socket.write(responseHeaders.concat('\r\n').join('\r\n'));

  const session = {
    socket,
    buffer: Buffer.alloc(0),
    id: null
  };

  clients.set(socket, session);

  socket.on('data', (data) => handleSocketData(session, data));
  socket.on('close', () => cleanupSocket(session));
  socket.on('error', () => cleanupSocket(session));
});

function cleanupSocket(session) {
  clients.delete(session.socket);
  if (session.id && players.has(session.id)) {
    players.delete(session.id);
    inputs.delete(session.id);
    broadcast({ type: 'left', id: session.id });
  }
}

function handleSocketData(session, chunk) {
  session.buffer = Buffer.concat([session.buffer, chunk]);

  while (session.buffer.length >= 2) {
    const firstByte = session.buffer[0];
    const secondByte = session.buffer[1];
    const isMasked = (secondByte & 0x80) === 0x80;
    let payloadLength = secondByte & 0x7f;
    let offset = 2;

    if (payloadLength === 126) {
      if (session.buffer.length < 4) return;
      payloadLength = session.buffer.readUInt16BE(2);
      offset += 2;
    } else if (payloadLength === 127) {
      session.socket.end();
      return;
    }

    const maskLength = isMasked ? 4 : 0;
    if (session.buffer.length < offset + maskLength + payloadLength) {
      return;
    }

    let payload = session.buffer.slice(offset + maskLength, offset + maskLength + payloadLength);

    if (isMasked) {
      const mask = session.buffer.slice(offset, offset + 4);
      payload = payload.map((byte, index) => byte ^ mask[index % 4]);
    }

    session.buffer = session.buffer.slice(offset + maskLength + payloadLength);

    const opcode = firstByte & 0x0f;
    if (opcode === 0x8) {
      session.socket.end();
      return;
    }

    if (opcode === 0x1) {
      const message = payload.toString('utf8');
      try {
        const data = JSON.parse(message);
        handleMessage(session, data);
      } catch (err) {
        // ignore malformed data
      }
    }
  }
}

function send(socket, payload) {
  const data = Buffer.from(JSON.stringify(payload));
  const payloadLength = data.length;
  let headerLength = 2;
  if (payloadLength >= 126 && payloadLength < 65536) {
    headerLength = 4;
  } else if (payloadLength >= 65536) {
    headerLength = 10;
  }

  const buffer = Buffer.alloc(headerLength + payloadLength);
  buffer[0] = 0x81;

  if (headerLength === 2) {
    buffer[1] = payloadLength;
    data.copy(buffer, 2);
  } else if (headerLength === 4) {
    buffer[1] = 126;
    buffer.writeUInt16BE(payloadLength, 2);
    data.copy(buffer, 4);
  } else {
    buffer[1] = 127;
    buffer.writeBigUInt64BE(BigInt(payloadLength), 2);
    data.copy(buffer, 10);
  }

  socket.write(buffer);
}

function broadcast(payload) {
  for (const { socket } of clients.values()) {
    try {
      send(socket, payload);
    } catch (err) {
      socket.end();
    }
  }
}

function handleMessage(session, data) {
  if (data.type === 'join') {
    if (session.id) return;
    const id = `p${nextPlayerId++}`;
    session.id = id;
    const color = sanitizeColor(data.color);
    const player = createPlayer(id, data.name || 'Player', color);
    players.set(id, player);
    inputs.set(id, defaultInput());
    send(session.socket, {
      type: 'welcome',
      id,
      stage: STAGE,
      constants: GAME_CONSTANTS
    });
    broadcast({
      type: 'system',
      message: `${player.name} joined the arena!`
    });
    return;
  }

  if (!session.id || !players.has(session.id)) {
    return;
  }

  if (data.type === 'input') {
    inputs.set(session.id, normalizeInput(data.input));
  }
}

function sanitizeColor(value = '#ff4757') {
  const HEX = /^#?[0-9a-fA-F]{6}$/;
  if (!value || !HEX.test(value)) {
    return '#ff4757';
  }
  return value.startsWith('#') ? value : `#${value}`;
}

function createPlayer(id, name, color) {
  return {
    id,
    name: name.trim().slice(0, 20) || 'Player',
    color,
    x: STAGE.width / 2 + (Math.random() * 200 - 100),
    y: STAGE.floorY,
    vx: 0,
    vy: 0,
    facing: 1,
    jumps: 2,
    attackTimer: 0,
    attackCooldown: 0,
    damage: 0,
    stocks: GAME_CONSTANTS.stocks,
    eliminated: false,
    jumpHeld: false,
    attackHeld: false
  };
}

function defaultInput() {
  return {
    left: false,
    right: false,
    jump: false,
    attack: false
  };
}

function normalizeInput(input = {}) {
  return {
    left: Boolean(input.left),
    right: Boolean(input.right),
    jump: Boolean(input.jump),
    attack: Boolean(input.attack)
  };
}

function updateGame(dt) {
  for (const player of players.values()) {
    if (player.eliminated) continue;
    const input = inputs.get(player.id) || defaultInput();
    applyMovement(player, input, dt);
  }

  handleAttacks();
}

function applyMovement(player, input, dt) {
  const moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  if (moveDir !== 0) {
    player.vx = GAME_CONSTANTS.moveSpeed * moveDir;
    player.facing = moveDir;
  } else {
    player.vx *= player.y >= STAGE.floorY - 0.1 ? GAME_CONSTANTS.groundFriction : GAME_CONSTANTS.airFriction;
    if (Math.abs(player.vx) < 2) player.vx = 0;
  }

  if (!player.jumpHeld && input.jump) {
    attemptJump(player);
  }
  player.jumpHeld = input.jump;

  if (!player.attackHeld && input.attack) {
    attemptAttack(player);
  }
  player.attackHeld = input.attack;

  player.vy += GAME_CONSTANTS.gravity * dt;
  if (player.vy > GAME_CONSTANTS.maxFallSpeed) {
    player.vy = GAME_CONSTANTS.maxFallSpeed;
  }

  const previousY = player.y;
  player.x += player.vx * dt;
  player.y += player.vy * dt;

  handlePlatformCollision(player, previousY);
  handleBounds(player);

  if (player.attackCooldown > 0) {
    player.attackCooldown -= dt;
  }
  if (player.attackTimer > 0) {
    player.attackTimer -= dt;
  }
}

function attemptJump(player) {
  if (player.y >= STAGE.floorY - 1) {
    player.vy = -GAME_CONSTANTS.jumpForce;
    player.jumps = 1;
    return;
  }
  if (player.jumps > 0) {
    player.vy = -GAME_CONSTANTS.jumpForce;
    player.jumps -= 1;
  }
}

function attemptAttack(player) {
  if (player.attackCooldown > 0 || player.attackTimer > 0) return;
  player.attackTimer = GAME_CONSTANTS.attackDuration;
  player.attackCooldown = GAME_CONSTANTS.attackCooldown;
}

function handlePlatformCollision(player, previousY) {
  const platformTop = STAGE.platform.y;
  const platformHalfWidth = STAGE.platform.width / 2;
  const platformLeft = STAGE.width / 2 - platformHalfWidth;
  const platformRight = STAGE.width / 2 + platformHalfWidth;

  if (player.vy >= 0 && player.y >= platformTop && previousY <= platformTop) {
    if (player.x >= platformLeft && player.x <= platformRight) {
      player.y = platformTop;
      player.vy = 0;
      player.jumps = 2;
    }
  }

  if (player.y >= STAGE.floorY) {
    player.y = STAGE.floorY;
    player.vy = 0;
    player.jumps = 2;
  }
}

function handleBounds(player) {
  const margin = 250;
  if (player.y > STAGE.height + margin || player.y < -margin || player.x < -margin || player.x > STAGE.width + margin) {
    player.stocks -= 1;
    player.damage = 0;
    if (player.stocks <= 0) {
      player.eliminated = true;
      broadcast({
        type: 'system',
        message: `${player.name} is out!`
      });
      return;
    }
    respawn(player);
  }
}

function respawn(player) {
  player.x = STAGE.width / 2 + (Math.random() * 200 - 100);
  player.y = STAGE.floorY;
  player.vx = 0;
  player.vy = 0;
  player.jumps = 2;
  player.attackTimer = 0;
  player.attackCooldown = 0;
  player.eliminated = false;
}

function handleAttacks() {
  const active = Array.from(players.values()).filter((p) => p.attackTimer > 0 && !p.eliminated);
  for (const attacker of active) {
    for (const target of players.values()) {
      if (target.id === attacker.id || target.eliminated) continue;
      const dx = target.x - attacker.x;
      const dy = target.y - attacker.y;
      const distance = Math.hypot(dx, dy);
      if (distance < GAME_CONSTANTS.attackRadius) {
        const knockbackMultiplier = 1 + target.damage / 100;
        target.vx = GAME_CONSTANTS.attackKnockback * attacker.facing * knockbackMultiplier;
        target.vy = -GAME_CONSTANTS.attackVertical * knockbackMultiplier;
        target.damage += 10;
      }
    }
  }
}

let snapshotAccumulator = 0;
let previous = Date.now();

setInterval(() => {
  const now = Date.now();
  const dt = Math.min((now - previous) / 1000, 0.05);
  previous = now;
  updateGame(dt);
  snapshotAccumulator += dt;
  if (snapshotAccumulator >= 1 / SNAPSHOT_RATE) {
    snapshotAccumulator = 0;
    broadcastState();
  }
}, 1000 / TICK_RATE);

function broadcastState() {
  const payload = {
    type: 'state',
    players: Array.from(players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      x: Number(p.x.toFixed(2)),
      y: Number(p.y.toFixed(2)),
      facing: p.facing,
      damage: Math.round(p.damage),
      stocks: p.stocks,
      attacking: p.attackTimer > 0,
      eliminated: p.eliminated
    }))
  };
  broadcast(payload);
}

server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
