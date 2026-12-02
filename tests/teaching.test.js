const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const T = require('../teaching');
const { randomUUID } = require('node:crypto');
const NOW = T.epoch('2027-01-15', '12:00');
const fixture = () => {
    const d = T.initialData();
    d.groups[0].rateCents = 2000;
    d.groups[0].zoomUrl = 'https://zoom.us/j/123456789';
    d.groups[1].zoomUrl = 'https://zoom.us/j/987654321';
    d.lessons[0] = { number: 1, title: 'Test lesson', notes: 'https://drive.google.com/file/d/notes/view', exercises: 'https://drive.google.com/file/d/exercises/view', recordings: { 'group-a': 'https://drive.google.com/file/d/a/view', 'group-b': 'https://drive.google.com/file/d/b/view' } };
    return d;
};
test('initial schedules contain 18 classes per group, with known dates and payment periods', () => {
    const d = fixture();
    assert.equal(d.sessions.length, 36);
    assert.equal(T.groupSessions(d, 'group-a')[0].date, '2027-01-18');
    assert.equal(T.groupSessions(d, 'group-b')[17].date, '2027-03-19');
    const p = T.paymentPeriods(d, 'group-a', 'a@example.test', NOW);
    assert.deepEqual(p.map(p => p.due), ['2027-01-16', '2027-01-30', '2027-02-13', '2027-02-27', '2027-03-13']);
    assert.deepEqual(p.map(p => p.expectedCents), [8000, 8000, 8000, 8000, 4000]);
});
test('Toronto time respects DST and rejects nonexistent times', () => {
    assert.equal(new Date(T.epoch('2027-01-18', '19:00')).toISOString(), '2027-01-19T00:00:00.000Z');
    assert.equal(new Date(T.epoch('2027-03-15', '19:00')).toISOString(), '2027-03-15T23:00:00.000Z');
    assert.throws(() => T.epoch('2027-03-14', '02:30'));
});
test('link validation excludes script URLs, misleading domains and Zoom host links', () => {
    for (const url of ['javascript:alert(1)', 'https://drive.google.com.evil.test/a', 'https://evil.test', 'https://user@drive.google.com/file/d/a/view'])
        assert.throws(() => T.url(url, 'Drive'));
    assert.equal(T.url('https://drive.google.com/file/d/a/view', 'Drive'), 'https://drive.google.com/file/d/a/view');
    assert.throws(() => T.url('https://zoom.us/s/123', 'Zoom'));
    assert.equal(T.url('https://us02web.zoom.us/j/123?pwd=test', 'Zoom'), 'https://us02web.zoom.us/j/123?pwd=test');
});
test('student resource and meeting visibility is limited to active enrollment and own group', () => {
    const d = fixture();
    for (const e of [null, { classId: 'group-a' }, { classId: 'group-a', access: 'suspended' }, { classId: 'other', access: 'active' }]) {
        const v = T.studentView(d, 'a@example.test', e, NOW);
        assert.deepEqual(v.lessons, []);
        assert.equal(v.zoomUrl, '');
    }
    const a = T.studentView(d, 'a@example.test', { classId: 'group-a', access: 'active' }, NOW);
    const b = T.studentView(d, 'b@example.test', { classId: 'group-b', access: 'active' }, NOW);
    assert.equal(a.lessons.length, 18);
    assert.equal(a.lessons[0].notes, b.lessons[0].notes);
    assert.equal(a.lessons[0].recording, d.lessons[0].recordings['group-a']);
    assert.equal(b.lessons[0].recording, d.lessons[0].recordings['group-b']);
    assert.ok(!JSON.stringify(a).includes(d.lessons[0].recordings['group-b']));
    assert.ok(!JSON.stringify(a).includes(d.groups[1].zoomUrl));
});
test('payment calculation sums transfers, isolates accounts and keeps final period half size', () => {
    const d = fixture();
    d.payments = [{ id: randomUUID(), email: 'a@example.test', groupId: 'group-a', period: 1, amountCents: 3000, paidOn: '2027-01-15', notes: 'private' }, { id: randomUUID(), email: 'b@example.test', groupId: 'group-a', period: 1, amountCents: 8000, paidOn: '2027-01-15' }];
    assert.equal(T.paymentPeriods(d, 'group-a', 'a@example.test', NOW)[0].receivedCents, 3000);
    assert.equal(T.paymentPeriods(d, 'group-a', 'b@example.test', NOW)[0].status, 'paid');
    const v = T.studentView(d, 'a@example.test', { classId: 'group-a', access: 'suspended' }, NOW);
    assert.equal(v.payments.length, 1);
    assert.ok(!Object.hasOwn(v.payments[0], 'notes'));
});
test('schedule edit rejects overlaps and impossible dates; next class excludes cancellation', () => {
    const d = fixture();
    assert.throws(() => T.sessionUpdate({ date: '2027-02-30', start: '19:00', end: '20:00', cancelled: false }, 'group-a', 1, d));
    assert.throws(() => T.sessionUpdate({ date: '2027-01-21', start: '19:30', end: '20:30', cancelled: false }, 'group-a', 1, d));
    d.sessions[0] = T.sessionUpdate({ date: '2027-01-18', start: '19:00', end: '20:00', cancelled: true }, 'group-a', 1, d);
    assert.equal(T.nextSession(d, 'group-a', NOW).lesson, 2);
    assert.equal(T.paymentPeriods(d, 'group-a', 'a@example.test', NOW)[0].due, '2027-01-19');
});
test('notification recipients and read receipts are isolated', () => {
    const d = fixture();
    T.addNotification(d, ['a@example.test'], 'Test title', 'Only A', NOW);
    const a = T.noticesFor(d, 'a@example.test', null, NOW);
    assert.equal(a.length, 1);
    assert.equal(T.noticesFor(d, 'b@example.test', null, NOW).length, 0);
    d.reads.push({ email: 'a@example.test', ids: [a[0].id] });
    assert.equal(T.noticesFor(d, 'a@example.test', null, NOW)[0].read, true);
});
test('automatic reminders are deterministic, group scoped and payment-aware', () => {
    const d = fixture();
    const e = { classId: 'group-a', access: 'active' };
    const before = T.epoch('2027-01-18', '18:30');
    const a = T.noticesFor(d, 'a@example.test', e, before);
    assert.ok(a.some(n => n.title === 'Class starts within one hour'));
    assert.ok(a.some(n => n.title === 'Payment overdue'));
    assert.deepEqual(a.map(n => n.id), T.noticesFor(d, 'a@example.test', e, before + 1000).map(n => n.id));
    assert.ok(!T.noticesFor(d, 'a@example.test', { ...e, access: 'suspended' }, before).some(n => n.title.includes('Class starts')));
});
test('new teaching storage persists and corrupted data is not replaced silently', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'java-teaching-'));
    try {
        const s = T.createTeachingStore(dir), d = s.read();
        d.lessons[0].title = 'Updated';
        s.save(d);
        assert.equal(T.createTeachingStore(dir).read().lessons[0].title, 'Updated');
        fs.writeFileSync(path.join(dir, 'teaching.json'), 'corrupt');
        assert.throws(() => T.createTeachingStore(dir));
        assert.equal(fs.readFileSync(path.join(dir, 'teaching.json'), 'utf8'), 'corrupt');
    }
    finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});
// Regression tests from the final application review.
test('a single instructor cannot teach two groups at overlapping times', () => {
    const data = fixture();
    const session = { date: '2027-01-19', start: '19:30', end: '20:30', cancelled: false };
    assert.throws(() => T.sessionUpdate(session, 'group-a', 1, data), /overlaps.*Group B/);
    // Adjacent sessions are allowed, and editing a session without changing it is allowed.
    assert.doesNotThrow(() => T.sessionUpdate({ ...session, start: '20:00', end: '21:00' }, 'group-a', 1, data));
    assert.doesNotThrow(() => T.sessionUpdate(data.sessions[0], 'group-a', 1, data));
});
test('canceled sessions do not block the schedule, but restoring one checks both groups', () => {
    const data = fixture();
    const session = { date: '2027-01-19', start: '19:00', end: '20:00', cancelled: true };
    data.sessions[0] = T.sessionUpdate(session, 'group-a', 1, data);
    assert.throws(() => T.sessionUpdate({ ...session, cancelled: false }, 'group-a', 1, data), /overlaps/);
    data.sessions.find(s => s.groupId === 'group-b' && s.lesson === 1).cancelled = true;
    assert.doesNotThrow(() => T.sessionUpdate({ ...session, cancelled: false }, 'group-a', 1, data));
});
test('unconfigured tuition never creates a due-soon or overdue payment reminder', () => {
    const data = T.initialData();
    const email = 'student@example.test';
    const enrollment = { classId: 'group-a', access: 'active' };
    for (const day of ['2027-01-15', '2027-01-17', '2027-04-01']) {
        const now = T.epoch(day, '12:00');
        assert.ok(T.paymentPeriods(data, 'group-a', email, now).every(p => p.status === 'fee-pending'));
        assert.ok(!T.noticesFor(data, email, enrollment, now).some(n => /Payment reminder|Payment overdue/.test(n.title)));
    }
    data.payments.push({ email, groupId: 'group-a', period: 1, amountCents: 2000 });
    assert.equal(T.paymentPeriods(data, 'group-a', email, NOW)[0].status, 'recorded');
    data.groups[0].rateCents = 3000;
    assert.equal(T.paymentPeriods(data, 'group-a', email, T.epoch('2027-01-17', '12:00'))[0].status, 'overdue');
});
test('temporary class cancellation preserves tuition while moving the due date', () => {
    const data = fixture();
    data.sessions[0].cancelled = true;
    const period = T.paymentPeriods(data, 'group-a', 'student@example.test', NOW)[0];
    assert.equal(period.expectedCents, 8000);
    assert.equal(period.due, '2027-01-19');
});
