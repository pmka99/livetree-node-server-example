# 🌳 Live Tree Backend
A collaborative category tree management system with locking, operation queue, change detection, and real‑time WebSocket updates.

## ✨ Features
✅ Tree CRUD – create, update, move, soft‑delete nodes and entire subtrees

✅ Collaborative Lock – only one user can edit the tree at a time (auto‑expiry, renewal)

✅ Operation Queue – sequential write operations with 200ms delay for consistency

✅ Change Detection – compare documents between two timestamps using createdAt, updatedAt, deletedAt

✅ WebSocket Real‑time – broadcast tree changes and lock status to all connected clients

✅ Automatic TTL Cleanup – soft‑deleted records are automatically removed after 7 days

✅ MongoDB Optimised – proper indexes, lean queries, and support for simple transactions

## Prerequisites
Node.js ≥ 18

MongoDB ≥ 5 (local or cloud)

npm or yarn


## 📦🚀 Installation & Setup

### Clone the repository
```bash
git clone https://github.com/your-repo/live-tree-backend.git
cd live-tree-backend
```

### Install dependencies
```bash
npm install
```

### Create .env file (copy the example)
```bash
cp .env.example .env
```

### Run in development mode
```bash
npm run dev
```

### Build and run in production
```bash
npm run build
npm start
```

Once running, the server listens on port 3001 by default:

HTTP API: http://localhost:3001

WebSocket: ws://localhost:3001


### Environment Variables
|Variable |	Description |	Default |
|:------:|:--------:|:-----------:|
|PORT |	Server port |	3001 |
|NODE_ENV |	Environment (development / production) |	development |
|MONGODB_URI |	MongoDB connection string |	mongodb://127.0.0.1:27017/test |

## 📁 Project Structure
```text
src/
├── dto/                # Data Transfer Objects (types)
│   └── category.dto.ts
├── lock/               # Lock management (LockManager)
│   ├── index.ts
│   └── lockManager.ts
├── models/             # Mongoose models
│   └── category.ts
├── routes/             # HTTP route handlers
│   ├── cruds/          # Category CRUD operations
│   │   ├── category.ts
│   │   ├── categoryChildren.ts
│   │   ├── categoryId.ts
│   │   ├── categoryMove.ts
│   │   ├── categoryNodeAndChildren.ts
│   │   └── categoryRoot.ts
│   ├── generate.ts     # Test data generator
│   └── lock.ts         # Lock routes
├── services/           # Business logic
│   ├── changeDetector.ts
│   ├── dbTimeService.ts
│   └── operationQueue.ts
├── websocket/          # WebSocket server and message types
│   ├── simpleServer.ts
│   └── types.ts
├── db.ts               # MongoDB connection
├── server.ts           # Main entry point
├── types.ts            # General TypeScript definitions
└── .env                # Environment variables (private)
```

## API Endpoints
All write operations (POST, PUT, DELETE) require the lock. The client must first acquire the lock and send the following headers:
```text
x-user-id: <user identifier>
x-user-name: <user display name>
```

Note: In development you can use any dummy values, but in production they should come from your authentication system.

### Lock Management (/api/lock)
|Method	 | Endpoint |	Description |	Example Body |
|:------:|:--------:|:-----------:|:------------:|
|GET |	/status	| Get current lock status |	– |
|POST |	/acquire |	Request the lock |	{ "userId": "u1", "userName": "Alice" } |
|POST |	/release |	Release the lock |	{ "userId": "u1" } |
|POST |	/extend |	Extend lock TTL |	{ "userId": "u1" } |

### Categories (/api/category)
|Method |	Endpoint |	Description |
|:------:|:--------:|:-----------:|
|POST	| /	| Create a new node (body: CreateCategoryDto) |
|GET	| /:id	| Get a node and its direct children |
|PUT	| /:id	| Update name or parent (body: UpdateCategoryDto) |
|DELETE	| /:id	| Soft‑delete a node (children moved to root) |
|PUT	| /:id/move	| Move a node to a different parent (body: { "newParentId": "..." }) |
|DELETE	| /:id/children	| Soft‑delete all children (parent stays) |
|DELETE	| /:id/nodeandchildren	| Soft‑delete the node and its entire subtree |

### Root (/api/category/root)
|Method	| Endpoint |	Description |
|:------:|:--------:|:-----------:|
|GET |	/	| Get the single root node (isRoot: true) |
|POST |	/	| Create the root node (only once) |

### Test Data Generator (/api/category/generate)
|Method |	Endpoint | Description |
|:------:|:--------:|:-----------:|
|GET |	/	| Create 100 root children + 100 grandchildren each (~10,100 nodes) – no lock needed |


### Response Format (successful write)
```json
{
  "success": true,
  "data": { ... },
  "timing": {
    "startTime": "2025-01-01T00:00:00.000Z",
    "endTime": "2025-01-01T00:00:00.200Z",
    "duration": 200
  },
  "changes": {
    "created": [...],
    "updated": [...],
    "deleted": [...]
  }
}
```

timing: database‑observed start and end times

changes: list of actual documents changed during the operation (detected via ChangeDetector)


## WebSocket

Connect to ws://localhost:3001?userId=...&userName=...

### Messages from Server
|Type |	Payload | Example |	Description |
|:------:|:--------:|:----:|:----------:|
|lock:status |	{ isLocked: true, lockedBy: "Alice", lockedById: "u1" } |	Lock status (sent initially and after any change) |
|nodes:change |	NodesChange object (created/updated/deleted) |	Broadcast after every successful write operation |
|ping |	{} |	Heartbeat request – client should reply with pong |
|pong |	{} |	Heartbeat response |


### Messages from Client (optional)
```text
{ "type": "ping" }   // keep‑alive
```
Note: Clients do not need to ACK messages – the server simply broadcasts changes to all connected clients.

## Architecture Diagram

```mermaid
graph TB
    ClientA[Client A<br/>Web/Desktop] 
    ClientB[Client B<br/>Web/Desktop]
    
    subgraph Server [Node.js Server]
        HTTP[HTTP Server<br/>Express]
        WS[WebSocket Server<br/>ws]
        Lock[LockManager<br/>single tree lock]
        Queue[OperationQueue<br/>sequential + delay 200ms]
        CD[ChangeDetector<br/>based on timestamps]
        DB[(MongoDB<br/>categories collection)]
    end

    ClientA -- HTTP (REST) --> HTTP
    ClientB -- HTTP --> HTTP
    ClientA -- WebSocket --> WS
    ClientB -- WebSocket --> WS

    HTTP -- acquire/release/extend --> Lock
    HTTP -- enqueue operation --> Queue
    Queue -- execute write --> DB
    Queue -- after commit --> CD
    CD -- fetch changes --> DB
    Queue -- broadcast nodes:change --> WS
    Lock -- lock status change --> WS

    WS -- broadcast to all clients --> ClientA
    WS -- broadcast to all clients --> ClientB

    DB -- TTL index (7 days) --> DB
```

## Write Operation Flow (e.g. create node)

1. Client acquires the lock via POST /api/lock/acquire.

2. Client sends a write request (e.g. POST /api/category) with headers x-user-id and x-user-name.

3. Route middleware checks that the lock is held by the same user (lockManager.isLockedByUser).

4. The actual operation is pushed into operationQueue.

5. The queue executes operations sequentially and waits 200ms after each.

6. Database timestamps are captured before and after execution (dbTimeService).

7. After the commit, ChangeDetector finds differences between the two timestamps by querying createdAt, updatedAt, and deletedAt.

8. The result (changes + metadata) is broadcast to all WebSocket clients via nodes:change.

9. The HTTP response includes timing and changes for the requesting client.



## Implementation Details

### Category Model
Soft‑delete fields: isDeleted, deletedAt, deletedBy

Partial TTL index: auto‑removes soft‑deleted documents after 7 days

Helper methods: softDelete() (instance), softDeleteMany(), softDeleteByQuery() (static)

hasChild flag for UI optimisation (avoids extra queries)

### Lock Manager
In‑memory lock (suitable for a single server instance)

TTL: 30 seconds (renewable)

Automatic timeout to release lock if not extended

Notifies WebSocket layer when lock status changes (via callback)

### Operation Queue
Serialises all write operations (CREATE, UPDATE, DELETE)

200ms delay between operations to avoid overlap and ensure MongoDB write persistence

After each operation, uses ChangeDetector to get changes and broadcasts via broadcastTreeChange

### Change Detector
No snapshot required – uses only createdAt, updatedAt, deletedAt

For a given time range, it finds three groups:

Documents with createdAt in range and isDeleted: false

Documents with updatedAt in range, createdAt != updatedAt, and isDeleted: false

Documents with deletedAt in range and isDeleted: true

Returns the changes object so clients know exactly what has changed

### WebSocket Server
Simple implementation using the ws library

Maintains a Map of active clients

Sends initial lock:status to each new client

Broadcasts nodes:change triggered by operationQueue (not inside route handlers)

Heartbeat (ping/pong) every 30 seconds to detect dead connections

## 🤝 Development & Contribution
Fork the repository.

Create a feature branch (git checkout -b feature/amazing-feature).

Commit your changes (git commit -m 'Add some amazing feature').

Push to the branch (git push origin feature/amazing-feature).

Open a Pull Request.

## 📄 License
MIT © Mohammad Karimi (https://github.com/pmka99)

## 📞 Contact
For questions or suggestions, please open an issue on GitHub or contact the maintainer.
[![GitHub](https://img.shields.io/badge/GitHub-pmka99-181717?logo=github&style=flat-square)](https://github.com/pmka99)
[![Email](https://img.shields.io/badge/Email-mohammad.karimi.wrk%40gmail.com-D14836?logo=gmail&style=flat-square)](mailto:mohammad.karimi.wrk@gmail.com)

Happy coding! 🚀