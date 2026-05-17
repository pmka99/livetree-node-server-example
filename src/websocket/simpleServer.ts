import { WebSocket, WebSocketServer } from 'ws';
import { IncomingMessage } from 'http';
import { LockManager } from '../lock/lockManager';

interface SimpleClient {
    id: string;
    userId: string;
    userName: string;
    ws: WebSocket;
}

const clients = new Map<string, SimpleClient>();
let lockManager: LockManager | null = null; // Will be set later

// Function to set the LockManager instance (from outside)
export function setLockManager(manager: LockManager) {
    lockManager = manager;
}

// Broadcast lock status (called from API)
export function broadcastLockStatus() {
    if (!lockManager) return;
    lockManager.getStatus()
        .then(({ isLocked, lock }) => {
            broadcastToAll({
                type: 'lock:status',
                payload: {
                    isLocked,
                    lockedBy: lock?.userName || null,
                    lockedById: lock?.userId || null,
                }
            });
        })
        .catch(err => console.error('❌ broadcastLockStatus error:', err));
}

function broadcastToAll(message: any, excludeClientId?: string) {
    const msgStr = JSON.stringify(message);
    clients.forEach(client => {
        if (client.id !== excludeClientId && client.ws.readyState === WebSocket.OPEN) {
            client.ws.send(msgStr);
        }
    });
}

export function setupWebSocketServer(server: any, lockMgr: LockManager) {
    lockManager = lockMgr; // Store instance
    const wss = new WebSocketServer({ server });

    wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
        try {
            const url = new URL(req.url!, `http://${req.headers.host}`);
            const userId = url.searchParams.get('userId') || `user-${Date.now()}`;
            const userName = url.searchParams.get('userName') || 'کاربر';
            const clientId = `${userId}-${Date.now()}`;

            const client: SimpleClient = { id: clientId, userId, userName, ws };
            clients.set(clientId, client);
            console.log(`🔗 Connected: ${userName} (${userId}) | Clients: ${clients.size}`);

            // ✅ Send initial lock status with error handling
            lockManager!.getStatus()
                .then(({ isLocked, lock }) => {
                    ws.send(JSON.stringify({
                        type: 'lock:status',
                        payload: {
                            isLocked,
                            lockedBy: lock?.userName || null,
                            lockedById: lock?.userId || null,
                        }
                    }));
                })
                .catch(err => console.error('❌ Error sending initial lock status:', err));

            // Respond to ping
            ws.on('message', (data: string) => {
                try {
                    const message = JSON.parse(data);
                    if (message.type === 'ping') {
                        ws.send(JSON.stringify({ type: 'pong' }));
                    }
                } catch (err) {
                    console.error('WebSocket message error:', err);
                }
            });

            ws.on('close', () => {
                clients.delete(clientId);
                console.log(`🔌 Disconnected: ${userName} (${userId}) | Clients: ${clients.size}`);
            });
        } catch (err) {
            console.error('❌ Error in connection handler:', err);
            ws.close(1011, 'Internal server error');
        }
    });

    // Heartbeat: send ping to all every 30 seconds
    setInterval(() => {
        clients.forEach(client => {
            if (client.ws.readyState === WebSocket.OPEN) {
                client.ws.send(JSON.stringify({ type: 'ping' }));
            }
        });
    }, 30000);

    console.log('✅ Simple WebSocket server ready');
}

// Broadcast tree changes (same as before)
export function broadcastTreeChange(changes: any) {
    broadcastToAll({
        type: 'nodes:change',
        payload: changes
    });
}