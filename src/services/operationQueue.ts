import { getDatabaseTime } from './dbTimeService';
import { ChangeDetector, ChangeResult } from './changeDetector';
import { NodesChange, OperationType } from '../websocket/types';
import { broadcastTreeChange } from '../websocket/simpleServer';

type QueuedOperation<T = any> = {
    id: string;
    execute: () => Promise<T>;
    resolve: (value: T) => void;
    reject: (error: any) => void;
    metadata: {
        operationType: OperationType;
        userId?: string;
        userName?: string;
        details?: any;
    };
};

class OperationQueueService {
    private queue: QueuedOperation[] = [];
    private isProcessing = false;
    private readonly DELAY_MS = 200;
    private onOperationComplete?: (operation: QueuedOperation, changes: ChangeResult) => void;

    setOnCompleteCallback(callback: (operation: QueuedOperation, changes: ChangeResult) => void) {
        this.onOperationComplete = callback;
    }

    async add<T>(
        execute: () => Promise<T>,
        metadata: {
            operationType: OperationType;
            userId?: string;
            userName?: string;
            details?: any;
        }
    ): Promise<{
        result: T;
        timing: { startTime: Date; endTime: Date; duration: number };
        changes: ChangeResult;
    }> {
        return new Promise((resolve, reject) => {
            this.queue.push({
                id: `${Date.now()}-${Math.random()}`,
                execute,
                resolve,
                reject,
                metadata
            });
            this.process();
        });
    }

    /**
     * Simple broadcast (using broadcastTreeChange from simpleServer)
     */
    private async broadcastNodesChange(
        operation: QueuedOperation,
        changes: ChangeResult,
        timing: { startTime: Date; endTime: Date; duration: number }
    ): Promise<void> {
        const hasChanges = changes.created.length > 0 ||
            changes.updated.length > 0 ||
            changes.deleted.length > 0;

        if (!hasChanges) return;

        const nodesChange: NodesChange = {
            operationId: operation.id,
            operationType: operation.metadata.operationType,
            timestamp: timing.endTime,
            changes: {
                created: changes.created.map(c => ({
                    id: c.id,
                    name: c.name,
                    data: c.data
                })),
                updated: changes.updated.map(u => ({
                    id: u.id,
                    name: u.name,
                    changes: u.changes || {},
                    data: u.data
                })),
                deleted: changes.deleted.map(d => ({
                    id: d.id,
                    name: d.name,
                    data: d.data
                }))
            },
            metadata: {
                userId: operation.metadata.userId,
                userName: operation.metadata.userName,
                details: operation.metadata.details
            }
        };

        // Use simple broadcast (no seq, ACK, offline queue)
        broadcastTreeChange(nodesChange);

        console.log(`📡 Broadcasted nodes:change via broadcastTreeChange: operation=${operation.metadata.operationType}, ` +
            `created=${changes.created.length}, updated=${changes.updated.length}, deleted=${changes.deleted.length}`);
    }

    private async process() {
        if (this.isProcessing || this.queue.length === 0) return;

        this.isProcessing = true;
        const operation = this.queue.shift()!;

        console.log(`🔄 Processing operation: ${operation.metadata.operationType} (${operation.id})`);

        let startTime: Date;
        try {
            startTime = await getDatabaseTime();
        } catch (error) {
            console.error('Failed to get start time:', error);
            operation.reject(error);
            this.isProcessing = false;
            this.process();
            return;
        }

        let result: any;
        let error: any;
        let success = false;

        const executeStart = Date.now();
        try {
            result = await operation.execute();
            success = true;
            console.log(`✅ Operation executed in ${Date.now() - executeStart}ms`);
        } catch (err) {
            error = err;
            console.error(`❌ Operation failed:`, err);
        }

        let endTime: Date;
        try {
            endTime = await getDatabaseTime();
        } catch (err) {
            console.error('Failed to get end time:', err);
            operation.reject(err);
            this.isProcessing = false;
            this.process();
            return;
        }

        const duration = endTime.getTime() - startTime.getTime();

        let changes: ChangeResult = { created: [], updated: [], deleted: [] };
        if (success) {
            try {
                const detectStart = Date.now();
                changes = await ChangeDetector.getChangesBetween(startTime, endTime, true);
                console.log(`🔍 Changes detected in ${Date.now() - detectStart}ms:`,
                    `created=${changes.created.length}, updated=${changes.updated.length}, deleted=${changes.deleted.length}`);
            } catch (err) {
                console.error('Error detecting changes:', err);
            }
        }

        if (success) {
            await this.broadcastNodesChange(operation, changes, { startTime, endTime, duration });
        }

        if (this.onOperationComplete && success) {
            this.onOperationComplete(operation, changes);
        }

        if (success) {
            operation.resolve({
                result,
                timing: { startTime, endTime, duration },
                changes
            });
        } else {
            operation.reject(error);
        }

        setTimeout(() => {
            this.isProcessing = false;
            this.process();
        }, this.DELAY_MS);
    }
}

export const operationQueue = new OperationQueueService();