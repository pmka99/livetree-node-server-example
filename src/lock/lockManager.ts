export interface Lock {
    userId: string;
    userName: string;
    acquiredAt: number;
    expiresAt: number;
}

export class LockManager {
    private lock: Lock | null = null;
    private readonly LOCK_TTL = 30; // seconds
    private expireTimer: NodeJS.Timeout | null = null;
    private onLockChangeCallback?: (isLocked: boolean, lock: Lock | null) => void;

    // Set callback for lock changes (e.g., for broadcast)
    setOnLockChange(callback: (isLocked: boolean, lock: Lock | null) => void) {
        this.onLockChangeCallback = callback;
    }

    private notifyChange() {
        if (this.onLockChangeCallback) {
            this.onLockChangeCallback(this.lock !== null, this.lock);
        }
    }

    private clearTimer() {
        if (this.expireTimer) {
            clearTimeout(this.expireTimer);
            this.expireTimer = null;
        }
    }

    private startTimer() {
        this.clearTimer();
        if (this.lock) {
            const remainingMs = (this.lock.expiresAt - Math.floor(Date.now() / 1000)) * 1000;
            if (remainingMs > 0) {
                this.expireTimer = setTimeout(() => {
                    if (this.lock) {
                        this.lock = null;
                        this.notifyChange(); // broadcast lock release
                        console.log('🔓 Lock expired and released automatically');
                    }
                    this.clearTimer();
                }, remainingMs);
            }
        }
    }

    async acquire(userId: string, userName: string): Promise<{ success: boolean; lockedBy?: string }> {
        // If lock exists and owned by same user, extend it
        if (this.lock && this.lock.userId === userId) {
            const now = Math.floor(Date.now() / 1000);
            this.lock.expiresAt = now + this.LOCK_TTL;
            this.startTimer(); // reset timer
            this.notifyChange();
            return { success: true };
        }
        // If no lock, acquire new
        if (!this.lock) {
            const now = Math.floor(Date.now() / 1000);
            const expiresAt = now + this.LOCK_TTL;
            this.lock = { userId, userName, acquiredAt: now, expiresAt };
            this.startTimer();
            this.notifyChange();
            return { success: true };
        }
        // Lock held by another user
        return { success: false, lockedBy: this.lock.userName };
    }

    async release(userId: string): Promise<boolean> {
        if (this.lock && this.lock.userId === userId) {
            this.lock = null;
            this.clearTimer();
            this.notifyChange();
            return true;
        }
        return false;
    }

    async getStatus(): Promise<{ isLocked: boolean; lock: Lock | null }> {
        if (this.lock) {
            // Check expiration
            const now = Math.floor(Date.now() / 1000);
            if (this.lock.expiresAt < now) {
                this.lock = null;
                this.clearTimer();
                this.notifyChange();
                return { isLocked: false, lock: null };
            }
            return { isLocked: true, lock: this.lock };
        }
        return { isLocked: false, lock: null };
    }

    async extend(userId: string): Promise<boolean> {
        if (this.lock && this.lock.userId === userId) {
            const now = Math.floor(Date.now() / 1000);
            this.lock.expiresAt = now + this.LOCK_TTL;
            this.startTimer(); // new timer
            this.notifyChange(); // optional: broadcast extension
            return true;
        }
        return false;
    }

    async isLockedByUser(userId: string): Promise<boolean> {
        if (this.lock && this.lock.userId === userId) {
            const now = Math.floor(Date.now() / 1000);
            if (this.lock.expiresAt < now) {
                this.lock = null;
                this.clearTimer();
                this.notifyChange();
                return false;
            }
            return true;
        }
        return false;
    }
}