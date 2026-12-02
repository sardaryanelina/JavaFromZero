// Run against a disposable real server and synthetic users. Never touches live data.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const T = require('../teaching');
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
test('Phase 5F real HTTP workflow, authorization, payments, notifications and restart', { timeout: 60000 }, async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'java-phase5f-'));
    const port = await freePort(), origin = `http://127.0.0.1:${port}`;
    const env = { ...process.env, NODE_ENV: 'development', PORT: String(port), DATA_DIR: dir, SESSION_SECRET: 'test-only-secret-not-for-real-deployment-0123456789', APP_ORIGIN: origin, TRUST_PROXY: '0' };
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
    async function req(url, { method = 'GET', body, cookie, sendOrigin = true, status = 200 } = {}) {
        const headers = {};
        if (cookie)
            headers.Cookie = cookie;
        if (sendOrigin)
            headers.Origin = origin;
        if (body !== undefined)
            headers['Content-Type'] = 'application/json';
        const response = await fetch(origin + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
        const text = await response.text();
        assert.equal(response.status, status, `${method} ${url}: ${text.slice(0, 250)}`);
        let json;
        try {
            json = JSON.parse(text);
        }
        catch {
        }
        return { json, text, response, cookie: response.headers.getSetCookie()[0]?.split(';')[0] };
    }
    const post = (url, body, cookie, status = 200) => req(url, { method: 'POST', body, cookie, status });
    const put = (url, body, cookie, status = 200) => req(url, { method: 'PUT', body, cookie, status });
    const get = (url, cookie, status = 200) => req(url, { cookie, status });
    const login = async (email, password = 'Sample-pass-123') => (await post('/api/login', { email, password })).cookie;
    const a = 'alice@example.test', b = 'bob@example.test', admin = 'teacher@example.test';
    await start();
    await get('/dashboard.html', null, 302);
    await get('/instructor.html', null, 302);
    await get('/api/instructor/overview', null, 401);
    for (const email of [a, b, admin])
        await post('/api/register', { name: email.split('@')[0], email, password: 'Sample-pass-123', role: 'instructor' });
    let ca = await login(a), cb = await login(b), legacyAdmin = await login(admin);
    assert.equal((await get('/api/me', ca)).json.role, 'student');
    await get('/api/instructor/overview', legacyAdmin, 403);
    await stop();
    const provision = spawnSync(process.execPath, ['scripts/provision-instructor.js', admin], { cwd: root, env, encoding: 'utf8' });
    assert.equal(provision.status, 0, provision.stderr);
    await start();
    await get('/api/me', legacyAdmin, 401);
    const ci = await login(admin);
    assert.equal((await get('/api/me', ci)).json.role, 'instructor');
    assert.equal((await get('/dashboard.html', ci, 302)).response.headers.get('location'), '/instructor.html');
    await get('/instructor.html', ci);
    await get('/instructor.html', ca, 403);
    await get('/api/instructor/overview', ca, 403);
    await get('/api/enrollment', ci, 403);
    await req('/api/instructor/groups/group-a', { method: 'PUT', cookie: ci, body: {}, sendOrigin: false, status: 403 });
    const ea = (await post('/api/enrollment', { classId: 'group-a', access: 'active' }, ca, 201)).json.enrollment;
    const eb = (await post('/api/enrollment', { classId: 'group-b' }, cb, 201)).json.enrollment;
    assert.equal(ea.access, 'pending');
    await put('/api/instructor/access', { email: a, groupId: 'group-a', selectionId: ea.selectionId, access: 'active' }, ca, 403);
    await put('/api/instructor/access', { email: a, groupId: 'group-a', selectionId: ea.selectionId, access: 'active' }, ci);
    await put('/api/instructor/access', { email: b, groupId: 'group-b', selectionId: eb.selectionId, access: 'active' }, ci);
    const groupA = { zoomUrl: 'https://zoom.us/j/12345', rateCents: 2000, interacEmail: 'payments@example.test' };
    await put('/api/instructor/groups/group-a', groupA, ci);
    await put('/api/instructor/groups/group-b', { ...groupA, zoomUrl: 'https://zoom.us/j/67890' }, ci);
    const resource = { title: 'Introduction', notes: 'https://drive.google.com/file/d/shared/view', exercises: 'https://drive.google.com/file/d/exercises/view', recordings: { 'group-a': 'https://drive.google.com/file/d/recording-a/view', 'group-b': 'https://drive.google.com/file/d/recording-b/view' } };
    await put('/api/instructor/lessons/1', { ...resource, notes: 'javascript:alert(1)' }, ci, 400);
    await put('/api/instructor/lessons/1', resource, ci);
    let va = (await get('/api/teaching/student', ca)).json, vb = (await get('/api/teaching/student', cb)).json;
    assert.equal(va.access, 'active');
    assert.equal(va.lessons[0].notes, vb.lessons[0].notes);
    assert.equal(va.lessons[0].recording, resource.recordings['group-a']);
    assert.equal(vb.lessons[0].recording, resource.recordings['group-b']);
    assert.ok(!JSON.stringify(va).includes(resource.recordings['group-b']));
    assert.ok(!JSON.stringify(va).includes('67890'));
    // The instructor cannot reschedule Group A over Group B.
    await put('/api/instructor/sessions/group-a/1', { date: '2027-01-19', start: '19:30', end: '20:30', cancelled: false }, ci, 400);
    await put('/api/instructor/sessions/group-a/1', { date: '2027-01-18', start: '18:30', end: '19:30', cancelled: false }, ci);
    assert.equal((await get('/api/instructor/overview', ci)).json.sessions.find(s => s.groupId === 'group-a' && s.lesson === 1).start, '18:30');
    const payment = { email: a, groupId: 'group-a', period: 1, amountCents: 8000, paidOn: T.localDate(), notes: 'private instructor note', requestId: randomUUID() };
    await post('/api/instructor/payments', payment, ci);
    await post('/api/instructor/payments', payment, ci);
    va = (await get('/api/teaching/student', ca)).json;
    assert.equal(va.periods[0].status, 'paid');
    assert.equal(va.payments.length, 1);
    assert.ok(!JSON.stringify(va).includes('private instructor note'));
    assert.equal((await get('/api/teaching/student', cb)).json.payments.length, 0);
    await post('/api/instructor/notifications', { audience: 'student', email: a, title: 'A only', message: 'Private message to A' }, ci);
    va = (await get('/api/teaching/student', ca)).json;
    const message = va.notifications.find(n => n.title === 'A only');
    assert.ok(message);
    assert.ok(!(await get('/api/teaching/student', cb)).json.notifications.some(n => n.title === 'A only'));
    await post('/api/teaching/notifications/read', { ids: [message.id] }, cb, 400);
    await post('/api/teaching/notifications/read', { ids: [message.id] }, ca);
    assert.equal((await get('/api/teaching/student', ca)).json.notifications.find(n => n.id === message.id).read, true);
    await put('/api/instructor/access', { email: a, groupId: 'group-a', selectionId: ea.selectionId, access: 'suspended' }, ci);
    va = (await get('/api/teaching/student', ca)).json;
    assert.equal(va.access, 'suspended');
    assert.deepEqual(va.lessons, []);
    assert.equal(va.zoomUrl, '');
    assert.equal(va.payments.length, 1);
    const switched = (await put('/api/enrollment', { classId: 'group-b' }, ca)).json.enrollment;
    assert.equal(switched.access, 'pending');
    assert.notEqual(switched.selectionId, ea.selectionId);
    await put('/api/instructor/access', { email: a, groupId: 'group-a', selectionId: ea.selectionId, access: 'active' }, ci, 409);
    await post('/api/availability', { days: ['Saturday'], startTime: '17:00', endTime: '20:00', notes: 'test' }, ca, 409);
    await post('/api/availability', { days: ['Saturday'], startTime: '17:00', endTime: '20:00', notes: 'test', confirmTransition: true }, ca, 201);
    assert.equal((await get('/api/enrollment', ca)).json.enrollment, null);
    assert.equal((await get('/api/instructor/overview', ci)).json.students.find(s => s.email === a).availability.days[0], 'Saturday');
    await put('/api/account/name', { name: 'Alice Updated' }, ca);
    assert.equal((await get('/api/me', ca)).json.name, 'Alice Updated');
    const oldCookie = ca;
    await put('/api/account/password', { currentPassword: 'wrong', newPassword: 'New-pass-12345' }, ca, 400);
    await put('/api/account/password', { currentPassword: 'Sample-pass-123', newPassword: 'New-pass-12345' }, ca);
    await get('/api/me', oldCookie, 401);
    await post('/api/login', { email: a, password: 'Sample-pass-123' }, null, 401);
    ca = await login(a, 'New-pass-12345');
    await stop();
    await start();
    assert.equal((await get('/api/me', ci)).json.role, 'instructor');
    assert.equal((await get('/api/me', ca)).json.name, 'Alice Updated');
    assert.equal((await get('/api/teaching/student', cb)).json.lessons[0].recording, resource.recordings['group-b']);
    assert.equal((await get('/api/teaching/student', ca)).json.payments.length, 1);
    await post('/api/logout', undefined, ci);
    await get('/api/instructor/overview', ci, 401);
    for (const pathname of ['/data/users.json', '/teaching.json', '/server.js', '/private/instructor.html', '/scripts/provision-instructor.js'])
        await get(pathname, cb, 404);
});
