import { WebSocket } from 'ws'  

export type Lock = {
    userId: string
    userName: string
    acquiredAt: number
    expiresAt: number
}

export type WebSocketMessage = {
    type: 'lock:acquired' | 'lock:released' | 'lock:status' | 'node:updated' | 'node:deleted' | 'sync:request'
    payload: any
}

export type Client = {
    id: string
    userId: string
    userName: string
    ws: WebSocket 
}