// New teaching endpoints reuse the existing session, CSRF protection and JSON storage.
const { randomUUID } = require('node:crypto');
const T = require('./teaching');
function installTeachingRoutes(app, context) {
    const { store, readUsers, saveUsers, readSelections, saveSelections, requireAccount, bcrypt, passwordLimiter } = context;
    const safe = handler => (req, res, next) => {
        try {
            handler(req, res);
        }
        catch (error) {
            if (error.status === 400 || error.status === 404 || error.status === 409 || error.status === 403)
                res.status(error.status).json({ message: error.message });
            else
                next(error);
        }
    };
    function instructor(req, res, next) {
        if (T.roleOf(req.account) !== 'instructor')
            return res.status(403).json({ message: 'Instructor access required.' });
        next();
    }
    function student(req, res, next) {
        if (T.roleOf(req.account) !== 'student')
            return res.status(403).json({ message: 'Student access required.' });
        next();
    }
    const admin = [requireAccount, instructor];
    const pupil = [requireAccount, student];
    const enrollmentOf = (selections, email) => selections.enrollments.find(e => e.email === email);
    const accounts = () => readUsers().filter(u => T.roleOf(u) === 'student');
    const findStudent = email => {
        const user = accounts().find(u => u.email === email);
        if (!user)
            T.bad('Student not found.', 404);
        return user;
    };
    const enrolledEmails = (selections, group, activeOnly = false) => selections.enrollments.filter(e => (!group || e.classId === group) && (!activeOnly || T.accessOf(e) === 'active')).map(e => e.email);
    const ok = (res, message) => res.json({ message });
    const body = req => req.body || {};
    app.get('/api/teaching/student', ...pupil, safe((req, res) => {
        const email = req.account.email;
        res.json(T.studentView(store.read(), email, enrollmentOf(readSelections(), email)));
    }));
    app.post('/api/teaching/notifications/read', ...pupil, safe((req, res) => {
        const data = store.read(), email = req.account.email;
        const valid = T.noticesFor(data, email, enrollmentOf(readSelections(), email)).map(n => n.id);
        const ids = body(req).ids;
        if (!Array.isArray(ids) || ids.length > 1000 || ids.some(id => typeof id !== 'string' || !valid.includes(id)))
            T.bad('Invalid notification selection. Refresh your notifications.');
        let record = data.reads.find(r => r.email === email);
        if (!record) {
            record = { email, ids: [] };
            data.reads.push(record);
        }
        record.ids = [...new Set([...record.ids, ...ids])];
        store.save(data);
        ok(res, 'Notifications marked as read.');
    }));
    app.get('/api/instructor/overview', ...admin, safe((req, res) => {
        const data = store.read(), selections = readSelections();
        const students = accounts().map(u => {
            const e = enrollmentOf(selections, u.email), a = selections.availability.find(r => r.email === u.email);
            return { name: u.name, email: u.email, groupId: e?.classId || null, selectionId: e?.selectionId || null, access: T.accessOf(e), availability: a || null, periods: e ? T.paymentPeriods(data, e.classId, u.email) : [], payments: data.payments.filter(p => p.email === u.email) };
        });
        // Never return password hashes, raw session records or account secrets.
        res.json({ students, groups: data.groups, lessons: data.lessons, sessions: data.sessions, notifications: data.notifications.map(({ id, title, message, createdAt, recipients }) => ({ id, title, message, createdAt, recipientCount: recipients.length })), nextClasses: T.GROUPS.map(id => T.nextSession(data, id)).filter(Boolean) });
    }));
    app.put('/api/instructor/access', ...admin, safe((req, res) => {
        const { email, groupId, selectionId, access } = body(req);
        findStudent(email);
        T.group(groupId);
        if (!['active', 'suspended', 'pending'].includes(access))
            T.bad('Invalid access status.');
        const selections = readSelections(), enrollment = enrollmentOf(selections, email);
        if (!enrollment || enrollment.classId !== groupId || enrollment.selectionId !== selectionId)
            T.bad('The student changed their enrollment. Refresh the student list.', 409);
        // Access is stored on this enrollment; switching/canceling removes approval atomically.
        enrollment.access = access;
        saveSelections(selections);
        // The access change is authoritative even if writing a notification fails later.
        try {
            const data = store.read();
            T.addNotification(data, [email], access === 'active' ? 'Course access approved' : access === 'suspended' ? 'Course access suspended' : 'Course access pending', access === 'active' ? 'Your course resources and Zoom access are available.' : 'Please contact your instructor regarding course access.');
            store.save(data);
        }
        catch (error) {
            console.error('Access notification failed:', error.code || error.name);
            return ok(res, 'Access updated. Notification could not be saved; contact the student directly.');
        }
        ok(res, 'Access updated. Update the student’s Google Drive permissions separately.');
    }));
    app.put('/api/instructor/groups/:id', ...admin, safe((req, res) => {
        const data = store.read(), value = T.groupUpdate(body(req), req.params.id);
        const previous = data.groups.find(g => g.id === value.id);
        if (previous.rateCents !== null && previous.rateCents !== value.rateCents && data.payments.some(p => p.groupId === value.id))
            T.bad('The fee cannot be changed after recording payments for this group.');
        data.groups = data.groups.map(g => g.id === value.id ? value : g);
        store.save(data);
        ok(res, 'Group settings saved.');
    }));
    app.put('/api/instructor/sessions/:id/:lesson', ...admin, safe((req, res) => {
        const data = store.read(), value = T.sessionUpdate(body(req), req.params.id, Number(req.params.lesson), data);
        const previous = data.sessions.find(s => s.groupId === value.groupId && s.lesson === value.lesson);
        data.sessions = data.sessions.map(s => s === previous ? value : s);
        if (JSON.stringify(previous) !== JSON.stringify(value))
            T.addNotification(data, enrolledEmails(readSelections(), value.groupId), value.cancelled ? 'Class canceled' : 'Class schedule updated', `${T.groupName(value.groupId)} · Lesson ${value.lesson}${value.cancelled ? ' has been canceled.' : ` is scheduled for ${value.date}, ${value.start}–${value.end} Montreal time.`}`);
        store.save(data);
        ok(res, 'Class schedule saved.');
    }));
    app.put('/api/instructor/lessons/:number', ...admin, safe((req, res) => {
        const data = store.read(), value = T.lessonUpdate(body(req), Number(req.params.number));
        const previous = data.lessons.find(l => l.number === value.number);
        const selections = readSelections();
        const common = (value.notes && value.notes !== previous.notes) || (value.exercises && value.exercises !== previous.exercises);
        const recipients = common ? enrolledEmails(selections, null, true) : [];
        for (const g of T.GROUPS)
            if (value.recordings[g] && value.recordings[g] !== previous.recordings[g])
                recipients.push(...enrolledEmails(selections, g, true));
        T.addNotification(data, recipients, 'New learning materials', `Lesson ${value.number} has new resources. Check your learning library.`);
        data.lessons = data.lessons.map(l => l.number === value.number ? value : l);
        store.save(data);
        ok(res, 'Lesson saved. Check Google Drive sharing permissions.');
    }));
    app.post('/api/instructor/payments', ...admin, safe((req, res) => {
        const value = body(req), email = findStudent(value.email).email, groupId = T.group(value.groupId);
        const e = enrollmentOf(readSelections(), email);
        if (!e || e.classId !== groupId)
            T.bad('The student is not currently enrolled in this group.', 409);
        const key = T.string(value.requestId, 64, 'payment request ID');
        if (!/^[a-f0-9-]{36}$/i.test(key))
            T.bad('Invalid payment request ID.');
        const payment = { id: key, email, groupId, period: T.integer(value.period, 1, 5, 'payment period'), amountCents: T.integer(value.amountCents, 1, 10000000, 'payment amount'), paidOn: T.date(value.paidOn), notes: T.string(value.notes, 500, 'payment notes', true) };
        if (payment.paidOn > T.localDate())
            T.bad('Payment received date cannot be in the future.');
        const data = store.read();
        const previous = data.payments.find(p => p.id === key);
        if (previous) {
            if (JSON.stringify(previous) === JSON.stringify(payment))
                return ok(res, 'Payment already recorded.');
            T.bad('Payment request conflicts with an existing record.', 409);
        }
        data.payments.push(payment);
        T.addNotification(data, [email], 'Payment received', `Your instructor recorded an Interac payment of CAD $${(payment.amountCents / 100).toFixed(2)} for ${T.groupName(groupId)}, payment period ${payment.period}.`);
        store.save(data);
        ok(res, 'Payment recorded.');
    }));
    app.delete('/api/instructor/payments/:id', ...admin, safe((req, res) => {
        const data = store.read(), payment = data.payments.find(p => p.id === req.params.id);
        if (!payment)
            T.bad('Payment not found.', 404);
        data.payments = data.payments.filter(p => p.id !== payment.id);
        T.addNotification(data, [payment.email], 'Payment record corrected', 'A payment record has been removed by your instructor. Check your payment history or contact your instructor.');
        store.save(data);
        ok(res, 'Payment record removed. This does not reverse an Interac transfer.');
    }));
    app.post('/api/instructor/notifications', ...admin, safe((req, res) => {
        const value = body(req), title = T.string(value.title, 120, 'notification title'), message = T.string(value.message, 1000, 'notification message');
        let recipients;
        if (value.audience === 'all')
            recipients = accounts().map(u => u.email);
        else if (value.audience === 'group')
            recipients = enrolledEmails(readSelections(), T.group(value.groupId));
        else if (value.audience === 'student')
            recipients = [findStudent(value.email).email];
        else
            T.bad('Choose a valid notification audience.');
        if (!recipients.length)
            T.bad('No students match this audience.');
        const data = store.read();
        T.addNotification(data, recipients, title, message);
        store.save(data);
        ok(res, 'In-app notification sent. No email was sent.');
    }));
    app.put('/api/account/name', requireAccount, safe((req, res) => {
        const name = T.string(body(req).name, 120, 'name');
        const users = readUsers(), user = users.find(u => u.email === req.account.email);
        user.name = name;
        saveUsers(users);
        res.json({ message: 'Name updated.', name });
    }));
    app.put('/api/account/password', requireAccount, passwordLimiter, safe((req, res) => {
        const { currentPassword, newPassword } = body(req);
        if (typeof currentPassword !== 'string' || !currentPassword || Buffer.byteLength(currentPassword) > 72 || typeof newPassword !== 'string' || newPassword.length < 8 || !newPassword.trim() || Buffer.byteLength(newPassword) > 72)
            T.bad('Enter your current password and a new password of at least 8 characters and no more than 72 bytes.');
        const users = readUsers(), user = users.find(u => u.email === req.account.email);
        if (!bcrypt.compareSync(currentPassword, user.password))
            T.bad('Current password is incorrect.');
        if (currentPassword === newPassword)
            T.bad('Choose a different new password.');
        user.password = bcrypt.hashSync(newPassword, 10);
        user.authVersion = T.versionOf(user) + 1;
        saveUsers(users);
        // Every existing session, including this one, now has an outdated version.
        res.json({ message: 'Password changed. Log in again with your new password.', reauthenticate: true });
    }));
}
module.exports = { installTeachingRoutes };
