// Private teaching data and business rules. No browser code or external API keys.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { readJsonFile, saveJsonFile } = require('./storage');
const GROUPS = ['group-a', 'group-b'];
const ZONE = 'America/Toronto';
const groupName = id => id === 'group-a' ? 'Group A' : 'Group B';
const roleOf = user => user.role === 'instructor' ? 'instructor' : 'student';
const versionOf = user => user.authVersion || 0;
function bad(message, status = 400) {
    const error = new Error(message);
    error.status = status;
    throw error;
}
function string(value, max, label, optional = false) {
    if (typeof value !== 'string' || value.length > max || (!optional && !value.trim()))
        bad(`Please provide a valid ${label}.`);
    return value.trim();
}
function group(value) {
    if (!GROUPS.includes(value))
        bad('Invalid class group.');
    return value;
}
function integer(value, min, max, label) {
    if (!Number.isInteger(value) || value < min || value > max)
        bad(`Invalid ${label}.`);
    return value;
}
function date(value) {
    if (typeof value !== 'string' || !/^20\d\d-\d\d-\d\d$/.test(value))
        bad('Choose a valid date.');
    const d = new Date(value + 'T00:00:00Z');
    if (!Number.isFinite(+d) || d.toISOString().slice(0, 10) !== value)
        bad('Choose a valid date.');
    return value;
}
function addDays(value, count) {
    const d = new Date(value + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + count);
    return d.toISOString().slice(0, 10);
}
function time(value) {
    if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value))
        bad('Choose a valid time.');
    return value;
}
const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
function localParts(ms) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(ms)).map(p => [p.type, p.value]));
    return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
}
function localDate(ms = Date.now()) {
    return localParts(ms).slice(0, 10);
}
// Interpret instructor-entered times in Montreal, not the server's timezone.
function epoch(day, clock) {
    const target = `${day}T${clock}:00`;
    const utc = Date.parse(target + 'Z');
    let result = utc;
    for (let i = 0; i < 4; i++) {
        const displayed = Date.parse(localParts(result) + 'Z');
        if (displayed === utc)
            return result;
        result += utc - displayed;
    }
    bad('This time does not exist in Montreal because of a clock change.');
}
function url(value, type) {
    const raw = string(value, 2000, `${type} link`, true);
    if (!raw)
        return '';
    let parsed;
    try {
        parsed = new URL(raw);
    }
    catch {
        bad(`Enter a valid HTTPS ${type} link.`);
    }
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port)
        bad(`Enter a valid HTTPS ${type} link.`);
    const host = parsed.hostname;
    if (type === 'Drive') {
        if (!['drive.google.com', 'docs.google.com'].includes(host))
            bad('Use a Google Drive or Google Docs link.');
    }
    else {
        if (!(host === 'zoom.us' || host.endsWith('.zoom.us') || host === 'zoom.com' || host.endsWith('.zoom.com')) || !/^\/(j|my|wc\/join)\//.test(parsed.pathname))
            bad('Use a Zoom participant join link, not a host start link.');
    }
    return parsed.href;
}
function initialData() {
    return {
        schema: 1,
        groups: GROUPS.map(id => ({ id, zoomUrl: '', rateCents: null, interacEmail: '' })),
        lessons: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, title: `Lesson ${String(i + 1).padStart(2, '0')}`, notes: '', exercises: '', recordings: { 'group-a': '', 'group-b': '' } })),
        sessions: GROUPS.flatMap(id => Array.from({ length: 18 }, (_, i) => ({ groupId: id, lesson: i + 1, date: addDays(id === 'group-a' ? '2027-01-18' : '2027-01-19', Math.floor(i / 2) * 7 + (i % 2) * 3), start: '19:00', end: '20:00', cancelled: false }))),
        payments: [], notifications: [], reads: []
    };
}
function createTeachingStore(directory) {
    const file = path.join(directory, 'teaching.json');
    if (!fs.existsSync(file))
        saveJsonFile(file, initialData());
    function read() {
        const data = readJsonFile(file);
        if (!data || data.schema !== 1 || !['groups', 'lessons', 'sessions', 'payments', 'notifications', 'reads'].every(k => Array.isArray(data[k])) ||
            data.groups.length !== 2 || data.lessons.length !== 18 || data.sessions.length !== 36 ||
            GROUPS.some(g => data.groups.filter(x => x.id === g).length !== 1 || Array.from({ length: 18 }, (_, i) => i + 1).some(n => data.sessions.filter(s => s.groupId === g && s.lesson === n).length !== 1)) ||
            Array.from({ length: 18 }, (_, i) => i + 1).some(n => data.lessons.filter(l => l.number === n).length !== 1))
            throw new Error('Invalid teaching storage format. Restore a known-good backup.');
        return data;
    }
    read();
    return { read, save: data => saveJsonFile(file, data) };
}
function accessOf(enrollment) {
    return !enrollment || !GROUPS.includes(enrollment.classId) ? 'not-enrolled' : ['active', 'suspended'].includes(enrollment.access) ? enrollment.access : 'pending';
}
function lessonUpdate(body, number) {
    return { number: integer(number, 1, 18, 'lesson number'), title: string(body.title, 160, 'lesson title'), notes: url(body.notes, 'Drive'), exercises: url(body.exercises, 'Drive'), recordings: { 'group-a': url(body.recordings?.['group-a'], 'Drive'), 'group-b': url(body.recordings?.['group-b'], 'Drive') } };
}
function groupUpdate(body, id) {
    const email = string(body.interacEmail, 254, 'Interac email', true);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        bad('Enter a valid Interac recipient email.');
    return { id: group(id), zoomUrl: url(body.zoomUrl, 'Zoom'), rateCents: body.rateCents === null ? null : integer(body.rateCents, 1, 1000000, 'lesson fee'), interacEmail: email };
}
function sessionUpdate(body, id, lesson, data) {
    const entry = { groupId: group(id), lesson: integer(lesson, 1, 18, 'lesson number'), date: date(body.date), start: time(body.start), end: time(body.end), cancelled: body.cancelled };
    if (typeof entry.cancelled !== 'boolean' || entry.start >= entry.end)
        bad('Choose an end time after the start time.');
    const start = epoch(entry.date, entry.start), end = epoch(entry.date, entry.end);
    if (end <= start)
        bad('Choose an end time after the start time.');
    // One instructor teaches both groups. Exclude only the session being edited.
    const conflict = data.sessions.find(s => !(s.groupId === id && s.lesson === lesson) && !s.cancelled &&
        s.date === entry.date && s.start < entry.end && entry.start < s.end);
    if (!entry.cancelled && conflict) {
        bad(`This overlaps another class: ${groupName(conflict.groupId)}, lesson ${conflict.lesson}.`);
    }
    return entry;
}
function groupSessions(data, id) {
    return data.sessions.filter(s => s.groupId === id).sort((a, b) => a.lesson - b.lesson);
}
function nextSession(data, id, now = Date.now()) {
    return groupSessions(data, id).filter(s => !s.cancelled && epoch(s.date, s.end) > now).sort((a, b) => epoch(a.date, a.start) - epoch(b.date, b.start))[0] || null;
}
// Five payment periods: four lessons each, except the final two lessons.
function paymentPeriods(data, id, email, now = Date.now()) {
    const settings = data.groups.find(g => g.id === id);
    if (!settings)
        return [];
    const sessions = groupSessions(data, id);
    return Array.from({ length: 5 }, (_, i) => {
        const first = i * 4 + 1, last = Math.min(first + 3, 18);
        const scheduled = sessions.filter(s => s.lesson >= first && s.lesson <= last && !s.cancelled).sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
        const due = scheduled.length ? addDays(scheduled[0].date, -2) : null;
        // Cancellation is temporary: the lesson remains in the fixed course fee.
        const expected = settings.rateCents === null ? null : settings.rateCents * (last - first + 1);
        const received = data.payments.filter(p => p.email === email && p.groupId === id && p.period === i + 1).reduce((sum, p) => sum + p.amountCents, 0);
        // An unknown fee is not an outstanding debt. Keep recorded transfers visible.
        let status;
        if (expected === null)
            status = received > 0 ? 'recorded' : 'fee-pending';
        else if (received >= expected)
            status = 'paid';
        else if (!due)
            status = 'unscheduled';
        else if (due < localDate(now))
            status = 'overdue';
        else if (due <= addDays(localDate(now), 3))
            status = 'due-soon';
        else
            status = received > 0 ? 'partial' : 'upcoming';
        return { period: i + 1, first, last, due, expectedCents: expected, receivedCents: received, status };
    });
}
function addNotification(data, recipients, title, message, now = Date.now()) {
    const emails = [...new Set(recipients)];
    if (!emails.length)
        return;
    data.notifications.push({ id: randomUUID(), recipients: emails, title, message, createdAt: new Date(now).toISOString() });
}
const stableId = (...parts) => createHash('sha256').update(parts.join('|')).digest('hex');
function noticesFor(data, email, enrollment, now = Date.now()) {
    const notices = data.notifications.filter(n => n.recipients.includes(email)).map(({ id, title, message, createdAt }) => ({ id, title, message, createdAt }));
    if (enrollment) {
        const groupId = enrollment.classId;
        const next = nextSession(data, groupId, now);
        if (next && accessOf(enrollment) === 'active') {
            const start = epoch(next.date, next.start), minutes = (start - now) / 60000;
            if (minutes >= 0 && minutes <= 24 * 60) {
                const stage = minutes <= 60 ? '1h' : '24h';
                notices.push({ id: stableId(email, groupId, next.lesson, next.date, next.start, stage), title: stage === '1h' ? 'Class starts within one hour' : 'Upcoming Java class', message: `${groupName(groupId)} · Lesson ${next.lesson} · ${next.date}, ${next.start} Montreal time. Open your dashboard to join.`, createdAt: new Date(start - (stage === '1h' ? 3600000 : 86400000)).toISOString() });
            }
        }
        const pending = paymentPeriods(data, groupId, email, now).find(p => ['overdue', 'due-soon'].includes(p.status));
        if (pending)
            notices.push({ id: stableId(email, groupId, pending.period, pending.due, pending.status), title: pending.status === 'overdue' ? 'Payment overdue' : 'Payment reminder', message: `Payment for lessons ${pending.first}–${pending.last} is due ${pending.due}. Please use Interac e-Transfer or contact your instructor.`, createdAt: new Date(epoch(pending.status === 'overdue' ? addDays(pending.due, 1) : addDays(pending.due, -3), '00:00')).toISOString() });
    }
    const read = new Set(data.reads.find(r => r.email === email)?.ids || []);
    return notices.map(n => ({ ...n, read: read.has(n.id) })).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
function studentView(data, email, enrollment, now = Date.now()) {
    const access = accessOf(enrollment), active = access === 'active';
    const groupId = enrollment?.classId || null;
    const settings = data.groups.find(g => g.id === groupId);
    const next = groupId ? nextSession(data, groupId, now) : null;
    return { access, groupId, nextClass: next, sessions: groupId ? groupSessions(data, groupId) : [], zoomUrl: active && next ? settings?.zoomUrl || '' : '',
        lessons: active ? data.lessons.map(l => ({ number: l.number, title: l.title, notes: l.notes, exercises: l.exercises, recording: l.recordings[groupId] || '' })) : [],
        periods: groupId ? paymentPeriods(data, groupId, email, now) : [],
        payments: data.payments.filter(p => p.email === email).map(({ id, groupId, period, amountCents, paidOn }) => ({ id, groupId, period, amountCents, paidOn })),
        interacEmail: settings?.interacEmail || '', notifications: noticesFor(data, email, enrollment, now) };
}
module.exports = { GROUPS, groupName, roleOf, versionOf, bad, string, group, integer, date, time, epoch, localDate, addDays, url, initialData, createTeachingStore, accessOf, lessonUpdate, groupUpdate, sessionUpdate, groupSessions, nextSession, paymentPeriods, addNotification, noticesFor, studentView };
