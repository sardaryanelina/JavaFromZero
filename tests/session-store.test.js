const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { promisify } = require("util");
const express = require("express");
const session = require("express-session");
const { JsonSessionStore, SESSION_MAX_AGE } = require("../session-store");
const { readJsonFile, saveJsonFile } = require("../storage");

function temporaryDirectory(t) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "javafromzero-session-test-"));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    return directory;
}

function call(store, method, ...args) {
    return promisify(store[method].bind(store))(...args);
}

function studentSession(email = "test@example.com", expiry = Date.now() + SESSION_MAX_AGE) {
    return { cookie: { expires: new Date(expiry).toISOString() }, user: { name: "Test", email } };
}

test("sessions persist after reopening storage and raw session IDs are not stored", async t => {
    const directory = temporaryDirectory(t);
    const store = new JsonSessionStore(directory);
    const data = studentSession();
    await call(store, "set", "synthetic-id", data);
    const reopened = new JsonSessionStore(directory);
    assert.deepEqual(await call(reopened, "get", "synthetic-id"), data);
    assert.equal(await call(reopened, "get", "unknown-id"), null);
    assert.ok(!fs.readFileSync(store.file, "utf8").includes("synthetic-id"));
});

test("logout removes only the matching session and touch cannot restore it", async t => {
    const directory = temporaryDirectory(t);
    const store = new JsonSessionStore(directory);
    const first = studentSession();
    const second = studentSession("other@example.com");
    await call(store, "set", "first", first);
    await call(store, "set", "second", second);
    await call(store, "destroy", "first");
    await call(store, "touch", "first", first);
    const reopened = new JsonSessionStore(directory);
    assert.equal(await call(reopened, "get", "first"), null);
    assert.deepEqual(await call(reopened, "get", "second"), second);
});

test("session updates and touches do not extend the original expiry", async t => {
    const store = new JsonSessionStore(temporaryDirectory(t));
    const initial = studentSession();
    await call(store, "set", "first", initial);
    const key = store.key("first");
    const expiry = readJsonFile(store.file)[key].expiresAt;
    const extended = studentSession("test@example.com", expiry + SESSION_MAX_AGE);
    await call(store, "touch", "first", extended);
    await call(store, "set", "first", extended);
    assert.equal(readJsonFile(store.file)[key].expiresAt, expiry);
});

test("expired sessions are rejected and removed on access or cleanup", async t => {
    const directory = temporaryDirectory(t);
    const store = new JsonSessionStore(directory);
    await call(store, "set", "first", studentSession());
    await call(store, "set", "second", studentSession());
    const records = readJsonFile(store.file);
    for (const record of Object.values(records)) record.expiresAt = Date.now() - 1;
    saveJsonFile(store.file, records);
    assert.equal(await call(store, "get", "first"), null);
    const reopened = new JsonSessionStore(directory);
    assert.deepEqual(readJsonFile(reopened.file), {});
});

test("corrupted session data fails closed without being overwritten", async t => {
    const directory = temporaryDirectory(t);
    const store = new JsonSessionStore(directory);
    fs.writeFileSync(store.file, "invalid JSON");
    await assert.rejects(call(store, "get", "first"));
    await assert.rejects(call(store, "set", "first", studentSession()));
    assert.throws(() => new JsonSessionStore(directory));
    assert.equal(fs.readFileSync(store.file, "utf8"), "invalid JSON");
});

// Use the real Express middleware and HTTP cookies, without real student data.
async function startTestServer(directory) {
    const app = express();
    app.use(session({
        store: new JsonSessionStore(directory),
        secret: "test-only-secret-not-used-in-production",
        resave: false,
        saveUninitialized: false,
        cookie: { httpOnly: true, sameSite: "lax", maxAge: SESSION_MAX_AGE }
    }));
    app.post("/login", (req, res, next) => {
        req.session.regenerate(error => {
            if (error) return next(error);
            req.session.user = { email: "test@example.com" };
            req.session.save(error => error ? next(error) : res.sendStatus(200));
        });
    });
    app.get("/me", (req, res) => req.session.user ? res.json(req.session.user) : res.sendStatus(401));
    app.post("/logout", (req, res, next) => {
        req.session.destroy(error => {
            if (error) return next(error);
            res.clearCookie("connect.sid", { path: "/", httpOnly: true, sameSite: "lax" });
            res.sendStatus(200);
        });
    });
    const server = await new Promise(resolve => {
        const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    });
    return {
        url: `http://127.0.0.1:${server.address().port}`,
        close: () => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    };
}

test("Express authentication persists across server recreation and logout invalidates the old cookie", async t => {
    const directory = temporaryDirectory(t);
    let server = await startTestServer(directory);
    try {
        assert.equal((await fetch(server.url + "/me")).status, 401);
        assert.deepEqual(readJsonFile(path.join(directory, "sessions.json")), {});
        const login = await fetch(server.url + "/login", { method: "POST" });
        assert.equal(login.status, 200);
        const cookie = login.headers.get("set-cookie").split(";")[0];
        const headers = { Cookie: cookie };
        assert.equal((await fetch(server.url + "/me", { headers })).status, 200);
        await server.close();
        server = await startTestServer(directory);
        const response = await fetch(server.url + "/me", { headers });
        assert.equal(response.status, 200);
        assert.deepEqual(await response.json(), { email: "test@example.com" });
        assert.equal((await fetch(server.url + "/logout", { method: "POST", headers })).status, 200);
        assert.equal((await fetch(server.url + "/me", { headers })).status, 401);
        await server.close();
        server = await startTestServer(directory);
        assert.equal((await fetch(server.url + "/me", { headers })).status, 401);
    } finally {
        await server.close();
    }
});
