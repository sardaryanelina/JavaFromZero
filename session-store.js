// Stores authenticated sessions in the private JSON storage directory.
const session = require("express-session");
const fs = require("fs");
const path = require("path");
const { createHash } = require("crypto");
const { readJsonFile, saveJsonFile } = require("./storage");

const SESSION_MAX_AGE = 8 * 60 * 60 * 1000;

// Implements the express-session store interface for a single server process.
class JsonSessionStore extends session.Store {
    constructor(directory) {
        super();
        this.file = path.join(directory, "sessions.json");
        if (!fs.existsSync(this.file)) {
            saveJsonFile(this.file, {});
        }
        // Validate existing storage and remove expired sessions at startup.
        this.pruneExpired();
    }

    // Store a hash of the session ID instead of the raw browser session ID.
    key(sid) {
        return createHash("sha256").update(sid).digest("hex");
    }

    // Fail safely on invalid data rather than silently replacing existing sessions.
    read() {
        const records = readJsonFile(this.file);
        if (!records || typeof records !== "object" || Array.isArray(records)) {
            throw new Error("Invalid session storage format.");
        }
        for (const [key, record] of Object.entries(records)) {
            if (!/^[a-f0-9]{64}$/.test(key) || !record ||
                !Number.isFinite(record.expiresAt) || !record.data ||
                typeof record.data !== "object" || Array.isArray(record.data) ||
                !record.data.cookie || typeof record.data.cookie !== "object") {
                throw new Error("Invalid stored session record.");
            }
        }
        return records;
    }

    // Report storage errors through the callback required by express-session.
    complete(callback, operation) {
        let result;
        let error = null;
        try {
            result = operation();
        } catch (caught) {
            error = caught;
        }
        if (typeof callback === "function") {
            queueMicrotask(() => callback(error, result));
        } else if (error) {
            throw error;
        }
    }

    // Retrieve only sessions that have not reached their server-side expiry.
    get(sid, callback) {
        this.complete(callback, () => {
            const records = this.read();
            const key = this.key(sid);
            const record = records[key];
            if (!record) {
                return null;
            }
            if (record.expiresAt <= Date.now()) {
                delete records[key];
                saveJsonFile(this.file, records);
                return null;
            }
            return record.data;
        });
    }

    // Save the session atomically and retain its original expiry on updates.
    set(sid, data, callback) {
        this.complete(callback, () => {
            const records = this.read();
            const key = this.key(sid);
            const now = Date.now();
            const cookieExpiry = data.cookie && data.cookie.expires
                ? new Date(data.cookie.expires).getTime() : now + SESSION_MAX_AGE;
            if (!Number.isFinite(cookieExpiry)) {
                throw new Error("Invalid session expiry.");
            }
            const expiresAt = Math.min(
                records[key]?.expiresAt ?? now + SESSION_MAX_AGE,
                cookieExpiry
            );
            if (expiresAt <= now) {
                delete records[key];
            } else {
                records[key] = { expiresAt, data };
            }
            saveJsonFile(this.file, records);
        });
    }

    // A normal request must not extend the fixed server-side session lifetime.
    // Avoid rewriting storage or recreating a session that was logged out.
    touch(sid, data, callback) {
        this.complete(callback, () => {});
    }

    // Permanently remove the stored session when the student logs out.
    destroy(sid, callback) {
        this.complete(callback, () => {
            const records = this.read();
            const key = this.key(sid);
            if (Object.hasOwn(records, key)) {
                delete records[key];
                saveJsonFile(this.file, records);
            }
        });
    }

    // Remove expired sessions, including those whose students never return.
    pruneExpired() {
        const records = this.read();
        const now = Date.now();
        let changed = false;
        for (const [key, record] of Object.entries(records)) {
            if (record.expiresAt <= now) {
                delete records[key];
                changed = true;
            }
        }
        if (changed) {
            saveJsonFile(this.file, records);
        }
    }
}

module.exports = { JsonSessionStore, SESSION_MAX_AGE };
