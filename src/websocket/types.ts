import { WebSocket } from 'ws';

export type OperationType = 'CREATE' | 'UPDATE' | 'DELETE';
export interface Client {
    id: string;
    userId: string;
    userName: string;
    ws: WebSocket;
    lastSeq: number;
    lastAckedSeq: number;
    isAlive: boolean;
    lastPongTime: number;  
    connectedAt: number;
}

export interface WebSocketMessage {
    type: string;
    payload?: any;
    seq?: number;
    timestamp?: number;
    replay?: boolean;
    requireAck?: boolean;
}

export interface AckMessage {
    type: 'message:ack' | 'sync:ack';
    payload: {
        seq: number;
        lastSeq?: number;
    };
}

export interface NodesChange {
    operationId: string;
    operationType: string;
    timestamp: Date;
    changes: {
        created: Array<{ id: string; name: string; data: any }>;
        updated: Array<{ id: string; name: string; changes: Record<string, { old: any; new: any }>; data: any }>;
        deleted: Array<{ id: string; name: string; data: any }>;
    };
    metadata?: {
        userId?: string;
        userName?: string;
        details?: any;
    };
}

export interface BroadcastMessage {
    type: 'nodes:change' | 'lock:status' | 'sync:complete' | 'ping' | 'pong';  
    payload: any;
    seq?: number;
    timestamp?: number;
    replay?: boolean;
}

