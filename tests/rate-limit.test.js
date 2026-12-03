// Verify IIS-style forwarded addresses against a disposable real server. Never touches live data.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const root = path.join(__dirname, '..');
async function freePort() {
    const s = net.createServer();
    s.listen(0, '127.0.0.1');
    await once(s, 'listening');
    const p = s.address().port;
    s.close();
    await once(s, 'close');
    return p;
}
const pause = ms => new Promise(r => setTimeout(r, ms));
test('Authentication rate limits normalize forwarded client addresses', { timeout: 60000 }, async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'java-rate-limit-'));
    const port = await freePort(), origin = `http://127.0.0.1:${port}`;
    const env = { ...process.env, NODE_ENV: 'development', PORT: String(port), DATA_DIR: dir, SESSION_SECRET: 'test-only-secret-not-for-real-deployment-0123456789', APP_ORIGIN: origin, TRUST_PROXY: '1' };
    delete env.APP_ENV_FILE;
    let child, logs = '';
    async function stop() {
        if (child && child.exitCode === null && child.signalCode === null) {
            child.kill();
            await once(child, 'exit');
        }
        child = null;
    }
    t.after(async () => {
        await stop();
        fs.rmSync(dir, { recursive: true, force: true });
    });
    async function start() {
        logs = '';
        child = spawn(process.execPath, ['server.js'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
        child.stdout.on('data', x => {
            logs += x;
        });
        child.stderr.on('data', x => {
            logs += x;
        });
        for (let i = 0; i < 100; i++) {
            if (child.exitCode !== null)
                throw new Error(logs);
            try {
                if ((await fetch(origin + '/index.html')).ok)
                    return;
            }
            catch {
            }
            await pause(50);
        }
        throw new Error('Server did not start: ' + logs);
    }
    // Simulate the header IIS supplies after appending the actual client address.
    async function req(url, ip, { method = 'POST', body = {}, cookie, status } = {}) {
        const headers = { Origin: origin, 'Content-Type': 'application/json', 'X-Forwarded-For': ip };
        if (cookie) headers.Cookie = cookie;
        const response = await fetch(origin + url, { method, headers, body: JSON.stringify(body), redirect: 'manual' });
        const text = await response.text();
        assert.equal(response.status, status, `${method} ${url}: ${text.slice(0, 250)}`);
        return response;
    }
    await start();

    // Create a synthetic account and authenticate before exercising password changes.
    const email = 'rate-limit@example.test', password = 'Sample-pass-123';
    await req('/api/register', '192.0.2.1:51000', { body: { name: 'Test Student', email, password }, status: 200 });
    const login = await req('/api/login', '192.0.2.1:51001', { body: { email, password }, status: 200 });
    const cookie = login.headers.getSetCookie()[0]?.split(';')[0];
    assert.ok(cookie);

    await t.test('login counts changing IPv4 ports and ignores earlier forwarded entries', async () => {
        for (let i = 0; i < 20; i++)
            await req('/api/login', `203.0.113.10, 192.0.2.10:${52000 + i}`, { status: 400 });
        await req('/api/login', '203.0.113.11, 192.0.2.10:53000', { status: 429 });
        await req('/api/login', '192.0.2.11:53000', { status: 400 });
    });
    await t.test('registration counts changing IPv4 ports', async () => {
        for (let i = 0; i < 10; i++)
            await req('/api/register', `192.0.2.20:${52000 + i}`, { status: 400 });
        await req('/api/register', '192.0.2.20:53000', { status: 429 });
        await req('/api/register', '192.0.2.21:53000', { status: 400 });
    });
    await t.test('password changes count changing IPv4 ports', async () => {
        const options = { method: 'PUT', cookie, body: { currentPassword: 'wrong', newPassword: 'New-pass-12345' } };
        for (let i = 0; i < 10; i++)
            await req('/api/account/password', `192.0.2.30:${52000 + i}`, { ...options, status: 400 });
        await req('/api/account/password', '192.0.2.30:53000', { ...options, status: 429 });
        await req('/api/account/password', '192.0.2.31:53000', { ...options, status: 400 });
    });
    await t.test('IPv6 addresses within the same subnet share a counter', async () => {
        for (let i = 0; i < 10; i++)
            await req('/api/register', `[2001:db8:1::${(i + 1).toString(16)}]:${52000 + i}`, { status: 400 });
        await req('/api/register', '2001:db8:1::abcd', { status: 429 });
        await req('/api/register', '2001:db8:2::1', { status: 400 });
    });
});
