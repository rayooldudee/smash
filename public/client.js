const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const joinForm = document.getElementById('join-form');
const joinScreen = document.getElementById('join-screen');
const hud = document.getElementById('hud');
const log = document.getElementById('log');

let socket = null;
let localPlayerId = null;
let stage = { width: canvas.width, height: canvas.height, floorY: canvas.height - 140, platform: { width: 360, y: 400 } };
let gameConstants = {};
let players = [];
let lastStateTime = performance.now();

const inputState = {
  left: false,
  right: false,
  jump: false,
  attack: false
};

joinForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const name = document.getElementById('name').value.trim() || 'Player';
  const color = document.getElementById('color').value;
  startConnection(name, color);
});

function startConnection(name, color) {
  if (socket && socket.readyState === WebSocket.OPEN) return;
  const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host;
  socket = new WebSocket(url);

  socket.addEventListener('open', () => {
    socket.send(
      JSON.stringify({
        type: 'join',
        name,
        color
      })
    );
  });

  socket.addEventListener('message', (event) => {
    try {
      const data = JSON.parse(event.data);
      handleServerMessage(data);
    } catch (err) {
      console.warn('Bad payload', err);
    }
  });

  socket.addEventListener('close', () => {
    addLog('Connection closed. Refresh to rejoin.');
    joinScreen.classList.remove('hidden');
  });
}

function handleServerMessage(data) {
  if (data.type === 'welcome') {
    localPlayerId = data.id;
    stage = data.stage;
    gameConstants = data.constants;
    joinScreen.classList.add('hidden');
    addLog('Joined the arena. Go wild!');
    return;
  }

  if (data.type === 'system') {
    addLog(data.message);
    return;
  }

  if (data.type === 'state') {
    players = data.players;
    lastStateTime = performance.now();
    updateHud();
  }
}

function updateHud() {
  hud.innerHTML = '';
  players.forEach((player) => {
    const div = document.createElement('div');
    div.className = 'player-card';
    div.innerHTML = `
      <span class="swatch" style="background:${player.color}"></span>
      <span class="name">${player.name}${player.id === localPlayerId ? ' (You)' : ''}</span>
      <span class="stats">${player.eliminated ? 'ELIMINATED' : `DMG ${player.damage}% • STOCKS ${player.stocks}`}</span>
    `;
    hud.appendChild(div);
  });
}

function addLog(message) {
  const p = document.createElement('p');
  p.textContent = `[${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}] ${message}`;
  log.appendChild(p);
  log.scrollTop = log.scrollHeight;
}

window.addEventListener('keydown', (event) => {
  setKey(event, true);
});

window.addEventListener('keyup', (event) => {
  setKey(event, false);
});

function setKey(event, pressed) {
  switch (event.code) {
    case 'ArrowLeft':
    case 'KeyA':
      inputState.left = pressed;
      break;
    case 'ArrowRight':
    case 'KeyD':
      inputState.right = pressed;
      break;
    case 'ArrowUp':
    case 'KeyW':
      inputState.jump = pressed;
      break;
    case 'KeyJ':
    case 'KeyF':
    case 'Space':
      inputState.attack = pressed;
      break;
    default:
      return;
  }
  event.preventDefault();
}

setInterval(() => {
  if (socket && socket.readyState === WebSocket.OPEN && localPlayerId) {
    socket.send(
      JSON.stringify({
        type: 'input',
        input: inputState
      })
    );
  }
}, 50);

function render() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawStage();
  players.forEach(drawPlayer);
  requestAnimationFrame(render);
}

function drawStage() {
  ctx.fillStyle = '#272a4d';
  ctx.fillRect(0, stage.floorY + 20, stage.width, stage.height - stage.floorY - 20);
  ctx.fillStyle = '#4f2a5f';
  ctx.fillRect(stage.width / 2 - stage.platform.width / 2, stage.platform.y, stage.platform.width, stage.platform.height || 20);
  ctx.fillStyle = '#673ab7';
  ctx.fillRect(0, stage.floorY, stage.width, 16);
}

function drawPlayer(player) {
  if (player.eliminated) {
    ctx.save();
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = player.color;
    ctx.fillRect(player.x - 20, player.y - 50, 40, 50);
    ctx.restore();
    return;
  }

  ctx.fillStyle = player.color;
  ctx.fillRect(player.x - 20, player.y - 55, 40, 55);

  ctx.fillStyle = '#fff';
  ctx.font = '16px Segoe UI';
  ctx.textAlign = 'center';
  ctx.fillText(player.name, player.x, player.y - 70);

  if (player.attacking) {
    ctx.strokeStyle = '#ffeb3b';
    ctx.lineWidth = 3;
    ctx.beginPath();
    const direction = player.facing >= 0 ? 1 : -1;
    ctx.arc(player.x + direction * 50, player.y - 30, 35, 0, Math.PI * 2);
    ctx.stroke();
  }
}

render();
