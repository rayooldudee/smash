# Friend Smash Arena

A LAN or internet-friendly browser brawler inspired by Super Smash Bros. Spin up the Node.js server, share the URL, and fight as you and your real-life friends inside a 2D arena.

## Features

- 🔥 Real-time multiplayer powered by a lightweight WebSocket server (no external dependencies).
- 🧑‍🤝‍🧑 Create fighters named after you and your friends with unique colors.
- 🕹️ Platform-fighter mechanics: double jumps, gravity, edge knockouts, and melee knockback.
- 🌐 Designed to run anywhere Node.js does—locally, on LAN, or a cloud VM.

## Getting Started

1. **Install dependencies** – only Node.js is required (no npm install step needed).
2. **Start the server**

   ```bash
   npm start
   ```

3. **Join the arena**
   - Open `http://localhost:3000` in your browser.
   - Share your machine's IP (e.g., `http://192.168.1.5:3000`) for LAN play.
   - If hosting remotely, expose port 3000 (or the `PORT` env variable you set).

4. **Controls**
   - Move: `A/D` or `←/→`
   - Jump: `W` or `↑`
   - Attack: `Space` or `J`

## Folder Structure

```
├── public
│   ├── index.html    # Join screen + canvas layout
│   ├── styles.css    # UI and HUD styling
│   └── client.js     # Canvas renderer, controls, WebSocket client
├── server.js         # Static file server + WebSocket game server
└── package.json
```

## Customization Ideas

- Update `GAME_CONSTANTS` inside `server.js` to tweak speed, gravity, or attack strength.
- Expand the `STAGE` object for additional platforms.
- Swap the rectangle fighters in `client.js` with sprite sheets if you want personalized art.

Have fun smashing!
