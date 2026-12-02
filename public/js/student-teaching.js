// Student learning library, payment overview and private notification inbox.
(() => {
    const { $, element, button, link, api, money, groupName, date, sessionText, statusName, notice, openDialog } = platform;
    const cards = [...document.querySelectorAll('[data-library]')];
    const titles = { notes: 'Lecture notes', recording: 'Video lessons', exercises: 'Exercises' };
    let current = null, category = 'notes', requestId = 0, marking = false, changing = false;
    function restrictedLabel(card) {
        const label = card.querySelector('[data-resource-count]'), icon = element('i', null, 'bi bi-lock me-1');
        icon.setAttribute('aria-hidden', 'true');
        label.replaceChildren(icon, document.createTextNode('Access restricted'));
    }
    function clearAccess(message = 'Checking course access…') {
        current = null;
        $('studentClassDates').replaceChildren();
        $('studentNextClass').hidden = true;
        $('studentZoomLink').removeAttribute('href');
        $('studentZoomLink').hidden = true;
        $('resourceAccessText').textContent = message;
        for (const card of cards) {
            card.disabled = true;
            restrictedLabel(card);
        }
        $('libraryList').replaceChildren(element('p', message, 'text-muted'));
        $('studentPaymentCard').hidden = true;
        $('studentPaymentPeriods').replaceChildren();
        $('studentPaymentHistory').replaceChildren();
        $('interacDetails').textContent = '';
        $('notificationCount').hidden = true;
        $('notificationUnreadSummary').textContent = '';
        $('notificationsList').replaceChildren();
        $('markNotifications').disabled = true;
    }
    function renderLibrary() {
        const list = $('libraryList');
        $('libraryTitle').textContent = titles[category];
        list.replaceChildren();
        $('libraryDescription').textContent = current?.access === 'active' ? `${groupName(current.groupId)} · Java for Beginners · 18 lessons` : 'Your instructor must approve course access.';
        if (current?.access !== 'active') {
            list.append(element('p', 'Learning materials are not available for your current account status.', 'text-muted'));
            return;
        }
        for (const lesson of current.lessons) {
            const row = element('div', null, 'teaching-item teaching-lesson-row');
            const number = element('span', String(lesson.number).padStart(2, '0'), 'teaching-lesson-number');
            const content = element('div', null, 'teaching-item-main');
            content.append(element('h3', lesson.title, 'h6 mb-1'), element('p', lesson[category] ? 'Available in Google Drive' : 'Not yet published', 'small text-muted mb-0'));
            row.append(number, content);
            if (lesson[category])
                row.append(link(category === 'recording' ? 'Watch ↗' : 'Open ↗', lesson[category]));
            else
                row.append(element('span', 'Unavailable', 'small text-muted'));
            list.append(row);
        }
    }
    function renderPayments() {
        const card = $('studentPaymentCard');
        card.hidden = !current?.groupId && !current?.payments.length;
        if (!current)
            return;
        const next = current.periods.find(p => !['paid', 'recorded'].includes(p.status));
        $('paymentStatus').textContent = next ? statusName(next.status) : current.periods.length ? (current.periods.some(p => p.expectedCents === null) ? 'Payment details pending' : 'All periods paid') : 'Payment history';
        $('paymentStatus').dataset.state = next?.status || 'paid';
        const summary = $('paymentSummary');
        summary.replaceChildren();
        if (next) {
            const count = next.last - next.first + 1, known = next.expectedCents !== null;
            const balance = known ? Math.max(0, next.expectedCents - next.receivedCents) : null;
            const grid = element('div', null, 'teaching-payment-grid');
            const amountBox = element('div');
            amountBox.append(element('p', next.receivedCents > 0 ? 'Remaining balance' : 'Next payment amount', 'small text-muted mb-1'), element('p', known ? `${money(balance)} CAD` : 'Payment details pending', 'teaching-payment-amount mb-1'), element('p', known ? `${count} lessons × ${money(next.expectedCents / count)}` : 'Your instructor will provide the lesson fee.', 'small text-muted mb-0'));
            const dueBox = element('div');
            dueBox.append(element('p', 'Payment due date', 'small text-muted mb-1'), element('p', known && next.due ? new Intl.DateTimeFormat('en-CA', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(next.due + 'T00:00:00Z')) : known ? 'Not scheduled' : 'Pending fee configuration', 'teaching-payment-date mb-1'), element('p', `Covers lessons ${next.first}–${next.last}`, 'small text-muted mb-0'));
            grid.append(amountBox, dueBox);
            summary.append(grid);
            if (known && next.receivedCents > 0 && next.expectedCents > 0) {
                const progress = element('div', null, 'teaching-payment-progress mt-3');
                const labels = element('div', null, 'd-flex justify-content-between flex-wrap gap-2 small');
                labels.append(element('span', `${money(next.receivedCents)} paid`, 'teaching-paid-text'), element('span', `${money(next.expectedCents)} total`, 'text-muted'));
                const bar = element('progress');
                bar.max = next.expectedCents;
                bar.value = Math.min(next.receivedCents, next.expectedCents);
                bar.setAttribute('aria-label', 'Payment progress');
                progress.append(labels, bar, element('p', `${Math.round(bar.value / bar.max * 100)}% paid`, 'small text-muted mb-0'));
                summary.append(progress);
            }
            summary.append(element('p', 'Payment frequency: Every two weeks', 'small text-muted mt-3 mb-1'), element('p', 'Payment method: Interac e-Transfer', 'small text-muted mb-0'));
        }
        else
            summary.append(element('p', current.periods.length ? 'View your recorded payments below.' : 'View payments from your previous enrollment.', 'mb-0'));
        $('interacDetails').textContent = current.interacEmail && current.periods.some(p => p.expectedCents !== null) ? `Send Interac e-Transfers to: ${current.interacEmail}` : 'Contact your instructor for payment instructions.';
        const periods = $('studentPaymentPeriods');
        periods.replaceChildren();
        for (const p of current.periods) {
            const box = element('div', null, 'teaching-item');
            box.append(element('h4', `Period ${p.period} · Lessons ${p.first}–${p.last}`, 'h6 mb-1'), element('p', `${statusName(p.status)} · ${p.expectedCents === null ? 'Due date pending fee' : `Due ${date(p.due)}`}`, 'mb-1'), element('p', `Expected: ${money(p.expectedCents)} · Received: ${money(p.receivedCents)}`, 'small text-muted mb-0'));
            periods.append(box);
        }
        if (!current.periods.length)
            periods.append(element('p', 'No current enrollment.', 'text-muted'));
        const history = $('studentPaymentHistory');
        history.replaceChildren();
        for (const p of [...current.payments].sort((a, b) => b.paidOn.localeCompare(a.paidOn)))
            history.append(element('p', `${date(p.paidOn)} · ${groupName(p.groupId)} · Period ${p.period} · ${money(p.amountCents)}`, 'teaching-item mb-0'));
        if (!current.payments.length)
            history.append(element('p', 'No payments recorded yet.', 'text-muted'));
    }
    function renderNotifications() {
        const list = $('notificationsList');
        list.replaceChildren();
        const notifications = current?.notifications || [], unread = notifications.filter(n => !n.read);
        $('notificationCount').textContent = unread.length;
        $('notificationCount').hidden = !unread.length;
        $('markNotifications').disabled = marking || !unread.length;
        $('notificationUnreadSummary').textContent = `${unread.length} unread notification${unread.length === 1 ? '' : 's'}`;
        for (const n of notifications) {
            const row = element('article', null, `teaching-item teaching-notification ${n.read ? '' : 'teaching-unread'}`);
            const title = n.title.toLowerCase();
            const type = title.includes('payment') ? 'wallet2' : title.includes('class') || title.includes('schedule') ? 'calendar-event' : title.includes('lesson') || title.includes('material') ? 'book' : title.includes('access') ? 'shield-check' : 'bell';
            const symbol = element('span', null, 'teaching-notification-icon');
            symbol.setAttribute('aria-hidden', 'true');
            symbol.append(element('i', null, `bi bi-${type}`));
            const content = element('div', null, 'teaching-item-main');
            const heading = element('div', null, 'd-flex align-items-start justify-content-between gap-2');
            heading.append(element('h3', n.title, 'h6 mb-1'));
            if (!n.read) {
                const dot = element('span', null, 'teaching-unread-dot');
                dot.setAttribute('aria-label', 'Unread');
                heading.append(dot);
            }
            const timestamp = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Toronto' }).format(new Date(n.createdAt));
            content.append(heading, element('p', n.message, 'small mb-2 teaching-prewrap'), element('p', timestamp, 'small text-muted mb-1'));
            if (!n.read)
                content.append(button('Mark as read', () => mark([n.id]), 'btn teaching-text-action btn-sm'));
            row.append(symbol, content);
            list.append(row);
        }
        if (!notifications.length)
            list.append(element('p', 'No notifications yet.', 'text-muted'));
    }
    function render() {
        const active = current.access === 'active';
        $('resourceAccessText').textContent = active ? 'Open your published lesson materials.' : current.access === 'suspended' ? 'Your course access is temporarily suspended. Contact your instructor.' : current.access === 'pending' ? 'Your enrollment is awaiting instructor approval.' : 'Choose a class and receive instructor approval to access resources.';
        for (const card of cards) {
            card.disabled = !active;
            if (active)
                card.querySelector('[data-resource-count]').textContent = `${current.lessons.filter(l => l[card.dataset.library]).length} of 18 lessons available`;
            else
                restrictedLabel(card);
        }
        $('studentNextClass').hidden = !current.groupId;
        $('studentAccessState').textContent = statusName(current.access);
        $('studentAccessState').dataset.state = current.access;
        $('studentNextLesson').textContent = current.nextClass ? `Lesson ${current.nextClass.lesson} · ${groupName(current.groupId)}` : 'No upcoming class';
        $('studentNextTime').textContent = sessionText(current.nextClass);
        const zoom = $('studentZoomLink');
        zoom.hidden = !current.zoomUrl;
        if (current.zoomUrl)
            zoom.href = current.zoomUrl;
        else
            zoom.removeAttribute('href');
        $('studentZoomStatus').textContent = active ? (current.zoomUrl ? '' : current.nextClass ? 'Zoom link will be provided by your instructor.' : '') : current.access === 'suspended' ? 'Zoom access is temporarily suspended.' : 'Zoom access requires instructor approval.';
        const dates = $('studentClassDates');
        dates.replaceChildren();
        for (const s of current.sessions) {
            const row = element('div', null, 'teaching-item');
            row.append(element('h3', `Lesson ${s.lesson}${s.cancelled ? ' · Canceled' : ''}`, 'h6 mb-1'), element('p', sessionText(s), 'mb-0'));
            dates.append(row);
        }
        renderPayments();
        renderLibrary();
        renderNotifications();
    }
    async function refresh({ reset = false } = {}) {
        if (changing)
            return false;
        const id = ++requestId;
        if (reset)
            clearAccess();
        try {
            const data = await api('/api/teaching/student');
            if (id !== requestId || changing)
                return false;
            current = data;
            render();
            notice('studentTeachingNotice', '');
            return true;
        }
        catch (e) {
            if (id === requestId) {
                clearAccess('Unable to verify course access. Refresh the page to try again.');
                notice('studentTeachingNotice', e.message, true);
            }
            return false;
        }
    }
    async function mark(ids) {
        if (marking || !ids.length)
            return;
        marking = true;
        $('markNotifications').disabled = true;
        try {
            for (let i = 0; i < ids.length; i += 200)
                await api('/api/teaching/notifications/read', 'POST', { ids: ids.slice(i, i + 200) });
            notice('notificationNotice', '');
            await refresh();
        }
        catch (e) {
            notice('notificationNotice', e.message, true);
        }
        finally {
            marking = false;
            renderNotifications();
        }
    }
    for (const card of cards)
        card.addEventListener('click', async () => {
            category = card.dataset.library;
            openDialog('libraryDialog');
            await refresh({ reset: true });
        });
    $('studentClassDatesButton').addEventListener('click', async () => {
        openDialog('studentClassDatesDialog');
        await refresh();
    });
    $('studentPaymentsButton').addEventListener('click', async () => {
        openDialog('studentPaymentsDialog');
        await refresh();
    });
    $('notificationButton').addEventListener('click', async () => {
        openDialog('notificationsDialog');
        await refresh();
    });
    $('markNotifications').addEventListener('click', () => mark((current?.notifications || []).filter(n => !n.read).map(n => n.id)));
    document.addEventListener('student-selection-changing', () => {
        changing = true;
        ++requestId;
        clearAccess();
    });
    document.addEventListener('student-selection-updated', () => {
        changing = false;
        refresh({ reset: true });
    });
    // dashboard.js coordinates periodic and return-to-page refreshes.
    clearAccess();
    refresh();
})();
