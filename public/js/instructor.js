// Instructor management. User-supplied names, notes and URLs are rendered as text or validated links.
(() => {
    const { $, element, button, link, api, money, groupName, date, time, sessionText, statusName, notice, openDialog, replaceOptions } = platform;
    let data = null, busy = false, activePanel = 'overview', paymentDraft = null;
    const panels = [...document.querySelectorAll('[data-panel]')];
    const empty = (parent, text) => parent.append(element('p', text, 'text-muted mb-0'));
    const selectedStudent = id => data.students.find(s => s.email === $(id).value);
    const setValue = (id, value) => {
        $(id).value = value ?? '';
    };
    const isoToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const amount = value => {
        const text = String(value);
        if (!/^\d+(\.\d{1,2})?$/.test(text))
            throw new Error('Enter a valid dollar amount with at most two decimal places.');
        return Math.round(Number(text) * 100);
    };
    const paging = {};
    function pageRows(key, rows, render, size = 10) {
        const state = paging[key] ||= { page: 1, size };
        const count = Math.max(1, Math.ceil(rows.length / state.size));
        state.page = Math.min(state.page, count);
        const first = (state.page - 1) * state.size, last = Math.min(first + state.size, rows.length);
        const root = $(key + 'Pager');
        root.replaceChildren();
        const countText = element('span', `Showing ${rows.length ? first + 1 : 0}–${last} of ${rows.length}`, 'small text-muted');
        countText.setAttribute('role', 'status');
        root.append(countText);
        const controls = element('div', null, 'management-page-controls');
        const prev = button('Previous', () => {
            state.page--;
            render();
            focusPager(key, 'previous');
        }, 'btn teaching-secondary btn-sm');
        prev.disabled = state.page === 1;
        prev.dataset.pageControl = 'previous';
        const next = button('Next', () => {
            state.page++;
            render();
            focusPager(key, 'next');
        }, 'btn teaching-secondary btn-sm');
        next.disabled = state.page === count;
        next.dataset.pageControl = 'next';
        const label = element('label', 'Rows per page', 'small');
        label.htmlFor = key + 'PageSize';
        const select = element('select', null, 'form-select form-select-sm');
        select.id = key + 'PageSize';
        replaceOptions(select, [5, 10, 20, 50].map(n => ({ value: n, label: n })), state.size);
        select.addEventListener('change', () => {
            state.size = Number(select.value);
            state.page = 1;
            render();
            $(key + 'PageSize').focus();
        });
        controls.append(label, select, prev, element('span', `${state.page} / ${count}`, 'small management-page-number'), next);
        root.append(controls);
        return rows.slice(first, last);
    }
    function focusPager(key, control) {
        const root = $(key + 'Pager');
        const target = root.querySelector(`[data-page-control="${control}"]:not(:disabled)`) || root.querySelector('[data-page-control]:not(:disabled)') || $(key + 'PageSize');
        target?.focus();
    }
    function resetPage(key) {
        if (paging[key])
            paging[key].page = 1;
    }
    function tableRows(parent, headers, rows, caption) {
        const table = element('table', null, 'management-table');
        const head = element('thead'), h = element('tr');
        headers.forEach(title => {
            const th = element('th', title);
            th.scope = 'col';
            h.append(th);
        });
        head.append(h);
        table.append(element('caption', caption, 'visually-hidden'), head);
        const body = element('tbody');
        rows.forEach(cells => {
            const tr = element('tr');
            cells.forEach((value, i) => {
                const cell = element(i === 0 ? 'th' : 'td');
                if (i === 0)
                    cell.scope = 'row';
                cell.dataset.label = headers[i];
                if (value instanceof Node)
                    cell.append(value);
                else
                    cell.textContent = String(value ?? '');
                tr.append(cell);
            });
            body.append(tr);
        });
        table.append(body);
        parent.append(table);
    }
    function details(title, nodes) {
        $('recordDetailsTitle').textContent = title;
        $('recordDetailsBody').replaceChildren(...nodes);
        openDialog('recordDetailsDialog');
    }
    function stamp(value) {
        return new Intl.DateTimeFormat('en-CA', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Toronto' }).format(new Date(value));
    }
    function person(s) {
        const name = element('div');
        name.append(element('span', s.name, 'fw-semibold d-block'), element('span', s.email, 'small text-muted d-block fw-normal'));
        return name;
    }
    function composeFor(s) {
        selectPanel('notifications');
        notice('composeDialogNotice', '');
        $('noticeAudience').value = 'student';
        $('noticeStudent').value = s.email;
        audienceChanged();
        openDialog('composeDialog');
        $('noticeTitle').focus();
    }
    function ask(message, label = 'Confirm') {
        const dialog = $('instructorConfirm');
        if (dialog.open)
            return Promise.resolve(false);
        $('instructorConfirmText').textContent = message;
        $('instructorConfirmAccept').textContent = label;
        dialog.returnValue = 'cancel';
        return new Promise(resolve => {
            $('instructorConfirmBack').onclick = () => dialog.close('cancel');
            $('instructorConfirmAccept').onclick = () => dialog.close('accept');
            dialog.addEventListener('close', () => resolve(dialog.returnValue === 'accept'), { once: true });
            dialog.showModal();
            $('instructorConfirmBack').focus();
        });
    }
    function selectPanel(name) {
        if (busy || !data)
            return;
        activePanel = name;
        panels.forEach(b => {
            const active = b.dataset.panel === name;
            b.setAttribute('aria-pressed', String(active));
            $('panel-' + b.dataset.panel).hidden = !active;
        });
    }
    panels.forEach(b => b.addEventListener('click', () => selectPanel(b.dataset.panel)));
    function badge(state) {
        const tag = element('span', statusName(state), 'teaching-state');
        tag.dataset.state = state;
        return tag;
    }
    function block(title, description) {
        const row = element('article', null, 'teaching-item');
        row.append(element('h3', title, 'h6 mb-1'), element('p', description, 'small text-muted mb-2'));
        return row;
    }
    function controlRow() {
        return element('div', null, 'd-flex gap-2 flex-wrap align-items-center');
    }
    function renderOverview() {
        const stats = $('instructorStats');
        stats.replaceChildren();
        const values = [['Registered students', data.students.length], ['Active students', data.students.filter(s => s.access === 'active').length], ['Payments overdue', data.students.filter(s => s.periods.some(p => p.status === 'overdue')).length], ['Availability requests', data.students.filter(s => s.availability).length]];
        for (const [label, value] of values) {
            const col = element('div', null, 'col-6 col-lg-3');
            const card = element('div', null, 'teaching-stat');
            card.append(element('strong', value), element('span', label));
            col.append(card);
            stats.append(col);
        }
        const next = $('instructorNextClasses');
        next.replaceChildren();
        for (const s of data.nextClasses) {
            const row = block(`${groupName(s.groupId)} · Lesson ${s.lesson}`, sessionText(s));
            const url = data.groups.find(g => g.id === s.groupId)?.zoomUrl;
            if (url)
                row.append(link('Open Zoom meeting ↗', url));
            else
                row.append(element('span', 'Zoom link not configured.', 'small text-muted'));
            next.append(row);
        }
        if (!data.nextClasses.length)
            empty(next, 'No upcoming classes.');
    }
    // Compact student table; actions remain in a focused, accessible dialog.
    function renderStudents() {
        const list = $('instructorStudents'), query = $('studentSearch').value.trim().toLowerCase(), filter = $('studentFilter').value, access = $('studentAccessFilter').value;
        list.replaceChildren();
        const students = data.students.filter(s => (s.name + ' ' + s.email).toLowerCase().includes(query) && (filter === 'all' || (filter === 'waiting' ? !!s.availability : filter === 'none' ? !s.groupId && !s.availability : s.groupId === filter)) && (access === 'all' || s.access === access));
        const sort = $('studentSort').value;
        if (sort === 'recent')
            students.reverse();
        else if (sort === 'name' || sort === 'name-desc')
            students.sort((a, b) => (sort === 'name' ? 1 : -1) * a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
        else if (sort === 'access')
            students.sort((a, b) => statusName(a.access).localeCompare(statusName(b.access)) || a.name.localeCompare(b.name));
        const visible = pageRows('student', students, renderStudents);
        if (!students.length) {
            empty(list, 'No matching students.');
            return;
        }
        const table = element('table', null, 'teaching-student-table');
        const caption = element('caption', `${students.length} matching student(s)`, 'visually-hidden');
        const head = element('thead'), heading = element('tr');
        for (const title of ['Student', 'Group', 'Access', 'Actions']) {
            const th = element('th', title);
            th.scope = 'col';
            heading.append(th);
        }
        head.append(heading);
        table.append(caption, head);
        const body = element('tbody');
        for (const s of visible) {
            const row = element('tr');
            const name = element('th', null, 'teaching-student-name');
            name.scope = 'row';
            name.append(element('span', s.name, 'fw-semibold d-block'), element('span', s.email, 'small text-muted d-block fw-normal'));
            const group = element('td', s.groupId ? groupName(s.groupId) : s.availability ? 'Waiting' : '—');
            group.dataset.label = 'Group';
            const accessCell = element('td');
            accessCell.dataset.label = 'Access';
            accessCell.append(badge(s.access));
            const action = element('td');
            action.dataset.label = 'Actions';
            const manage = button('Manage', () => manageStudent(s), 'btn teaching-secondary btn-sm');
            manage.setAttribute('aria-label', `Manage ${s.name}`);
            manage.setAttribute('aria-haspopup', 'dialog');
            action.append(manage);
            row.append(name, group, accessCell, action);
            body.append(row);
        }
        table.append(body);
        list.append(table);
    }
    function manageStudent(s) {
        if (busy)
            return;
        const dialog = $('studentManageDialog'), details = $('studentManageDetails'), actions = $('studentManageActions');
        details.replaceChildren(element('h3', s.name, 'h5'), element('p', s.email, 'text-muted teaching-prewrap'), element('p', s.groupId ? groupName(s.groupId) : s.availability ? 'Waiting for another class' : 'No class selected', 'mb-2'), badge(s.access));
        actions.replaceChildren();
        if (s.groupId) {
            const next = s.access === 'active' ? 'suspended' : 'active', label = next === 'suspended' ? 'Suspend access' : s.access === 'suspended' ? 'Restore access' : 'Approve access';
            actions.append(button(label, async () => {
                dialog.close();
                if (busy || !await ask(`${label} for ${s.name} in ${groupName(s.groupId)}? Update Google Drive permissions separately.`, label))
                    return;
                await mutate('/api/instructor/access', 'PUT', { email: s.email, groupId: s.groupId, selectionId: s.selectionId, access: next });
            }, next === 'active' ? 'btn auth-btn m-0' : 'btn btn-outline-danger'));
            actions.append(button('View payments', () => {
                dialog.close();
                selectPanel('payments');
                $('paymentStudentSearch').value = '';
                populatePaymentStudents(s.email);
                $('paymentStudent').focus();
            }));
        }
        actions.append(button('Send message', () => {
            dialog.close();
            composeFor(s);
        }));
        openDialog('studentManageDialog');
    }
    function renderGroup() {
        const g = data.groups.find(g => g.id === $('classGroup').value);
        setValue('zoomUrl', g.zoomUrl);
        const sessions = data.sessions.filter(s => s.groupId === g.id).sort((a, b) => a.lesson - b.lesson);
        replaceOptions($('classLesson'), sessions.map(s => ({ value: s.lesson, label: `Lesson ${s.lesson} · ${date(s.date)}${s.cancelled ? ' (Canceled)' : ''}` })), $('classLesson').value);
        renderSession();
        renderScheduleList();
    }
    function renderScheduleList() {
        const filter = $('sessionFilter').value, now = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
        const part = k => now.find(p => p.type === k).value;
        const current = `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`;
        const status = s => s.cancelled ? 'Canceled' : `${s.date}T${s.end}` <= current ? 'Past' : 'Upcoming';
        const rows = data.sessions.filter(s => s.groupId === $('classGroup').value).sort((a, b) => a.lesson - b.lesson).filter(s => filter === 'all' || status(s).toLowerCase() === (filter === 'cancelled' ? 'canceled' : filter));
        const list = $('classScheduleList');
        list.replaceChildren();
        const visible = pageRows('session', rows, renderScheduleList);
        if (!rows.length) {
            empty(list, 'No matching sessions.');
            return;
        }
        tableRows(list, ['Lesson', 'Date', 'Time (ET)', 'Status', 'Actions'], visible.map(s => [`Lesson ${s.lesson}`, date(s.date), `${time(s.start)}–${time(s.end)}`, element('span', status(s), 'small'), button('Edit', () => {
                $('classLesson').value = s.lesson;
                renderSession();
                notice('sessionEditDialogNotice', '');
                openDialog('sessionEditDialog');
                $('classDate').focus();
            }, 'btn teaching-secondary btn-sm')]), 'Class schedule');
    }
    function renderSession() {
        const s = data.sessions.find(s => s.groupId === $('classGroup').value && s.lesson === Number($('classLesson').value));
        if (!s)
            return;
        setValue('classDate', s.date);
        setValue('classStart', s.start);
        setValue('classEnd', s.end);
        $('classCancelled').checked = s.cancelled;
    }
    function renderLessons() {
        const lessons = [...data.lessons].sort((a, b) => a.number - b.number);
        replaceOptions($('lessonNumber'), lessons.map(l => ({ value: l.number, label: `${String(l.number).padStart(2, '0')} · ${l.title}` })), $('lessonNumber').value);
        renderLesson();
        renderLessonList();
    }
    function renderLessonList() {
        const links = l => [l.notes, l.exercises, l.recordings['group-a'], l.recordings['group-b']];
        const count = l => links(l).filter(Boolean).length;
        const lessons = [...data.lessons].sort((a, b) => a.number - b.number), filter = $('lessonFilter').value;
        $('lessonPublicationCount').textContent = `${lessons.length} lessons · ${lessons.filter(l => count(l) > 0).length} with published resources · ${lessons.filter(l => count(l) === 4).length} complete`;
        const rows = lessons.filter(l => filter === 'all' || filter === 'published' && count(l) > 0 || filter === 'missing' && count(l) < 4 || filter === 'complete' && count(l) === 4 || filter === 'none' && count(l) === 0);
        const list = $('instructorLessonList');
        list.replaceChildren();
        const visible = pageRows('lesson', rows, renderLessonList);
        const indicator = published => {
            const span = element('span', published ? 'Published' : 'Not published', published ? 'management-published' : 'management-unpublished');
            return span;
        };
        if (!rows.length) {
            empty(list, 'No matching lessons.');
            return;
        }
        tableRows(list, ['Lesson', 'Notes', 'Exercises', 'Video A', 'Video B', 'Actions'], visible.map(l => [`${String(l.number).padStart(2, '0')} · ${l.title}`, ...links(l).map(indicator), button('Edit', () => {
                $('lessonNumber').value = l.number;
                renderLesson();
                notice('lessonEditDialogNotice', '');
                openDialog('lessonEditDialog');
                $('lessonTitle').focus();
            }, 'btn teaching-secondary btn-sm')]), 'Lesson publication status');
    }
    function renderLesson() {
        const l = data.lessons.find(l => l.number === Number($('lessonNumber').value));
        if (!l)
            return;
        setValue('lessonTitle', l.title);
        setValue('lectureNotesUrl', l.notes);
        setValue('exercisesUrl', l.exercises);
        setValue('videoAUrl', l.recordings['group-a']);
        setValue('videoBUrl', l.recordings['group-b']);
    }
    function renderPaymentSettings() {
        const g = data.groups.find(g => g.id === $('paymentGroup').value);
        setValue('lessonRate', g.rateCents === null ? '' : (g.rateCents / 100).toFixed(2));
        setValue('interacEmail', g.interacEmail);
    }
    function populatePaymentStudents(preferred = $('paymentStudent').value) {
        const q = $('paymentStudentSearch').value.trim().toLowerCase();
        const options = data.students.filter(s => (s.name + ' ' + s.email).toLowerCase().includes(q)).map(s => ({ value: s.email, label: `${s.name} — ${s.email}` }));
        replaceOptions($('paymentStudent'), options, preferred);
        resetPage('payment');
        renderPayments();
    }
    function renderPayments() {
        const s = selectedStudent('paymentStudent'), periods = $('paymentPeriodsList'), history = $('instructorPaymentHistory');
        periods.replaceChildren();
        history.replaceChildren();
        $('recordPaymentForm').hidden = !s?.groupId;
        if (!s) {
            empty(periods, 'No matching students.');
            pageRows('payment', [], renderPaymentHistory);
            return;
        }
        if (s.periods.length)
            tableRows(periods, ['Lessons', 'Due date', 'Expected', 'Received', 'Status'], s.periods.map(p => [`${p.first}–${p.last}`, date(p.due), money(p.expectedCents), money(p.receivedCents), badge(p.status)]), 'Payment periods');
        else
            empty(periods, 'No current enrollment. Previous payment history is retained.');
        replaceOptions($('paymentPeriod'), s.periods.map(p => ({ value: p.period, label: `Period ${p.period} · Lessons ${p.first}–${p.last} · ${statusName(p.status)}` })), s.periods.find(p => !['paid', 'recorded'].includes(p.status))?.period || 1);
        $('paymentDate').value = isoToday();
        $('paymentDate').max = isoToday();
        renderPaymentHistory();
    }
    function renderPaymentHistory() {
        const s = selectedStudent('paymentStudent'), history = $('instructorPaymentHistory');
        history.replaceChildren();
        const rows = [...(s?.payments || [])].sort((a, b) => b.paidOn.localeCompare(a.paidOn));
        const visible = pageRows('payment', rows, renderPaymentHistory);
        if (!rows.length) {
            empty(history, 'No recorded payments.');
            return;
        }
        tableRows(history, ['Amount', 'Group / period', 'Received', 'Actions'], visible.map(p => {
            const view = button('View', () => {
                const remove = button('Remove incorrect record', async () => {
                    if (busy || !await ask('Remove this payment record? This does not reverse an Interac transfer.', 'Remove record'))
                        return;
                    await mutate('/api/instructor/payments/' + encodeURIComponent(p.id), 'DELETE', undefined, () => $('recordDetailsDialog').close());
                }, 'btn btn-outline-danger btn-sm');
                details('Payment details', [element('h3', money(p.amountCents), 'h5'), element('p', `${groupName(p.groupId)} · Period ${p.period} · Received ${date(p.paidOn)}`), element('p', p.notes || 'No private notes.', 'teaching-prewrap'), remove]);
            }, 'btn teaching-secondary btn-sm');
            return [money(p.amountCents), `${groupName(p.groupId)} · ${p.period}`, date(p.paidOn), view];
        }), 'Recorded payments');
    }
    function renderAvailability() {
        const list = $('instructorAvailability');
        list.replaceChildren();
        const q = $('availabilitySearch').value.trim().toLowerCase();
        const rows = data.students.filter(s => s.availability && (s.name + ' ' + s.email).toLowerCase().includes(q));
        const visible = pageRows('availability', rows, renderAvailability);
        if (!rows.length) {
            empty(list, 'No matching availability requests.');
            return;
        }
        tableRows(list, ['Student', 'Preferred days', 'Time (ET)', 'Actions'], visible.map(s => {
            const a = s.availability;
            const times = `${time(a.startTime)}–${time(a.endTime)}`;
            return [person(s), a.days.join(', '), times, button('View', () => details('Availability request', [person(s), element('p', a.days.join(', ')), element('p', times + ' (Montreal time)'), element('p', a.notes || 'No additional notes.', 'teaching-prewrap'), button('Send message', () => {
                        $('recordDetailsDialog').close();
                        composeFor(s);
                    })]), 'btn teaching-secondary btn-sm')];
        }), 'Availability requests');
    }
    function audienceChanged() {
        const a = $('noticeAudience').value;
        $('noticeStudentField').hidden = a !== 'student';
        $('noticeGroupField').hidden = a !== 'group';
    }
    function noticeCategory(n) {
        const title = n.title.toLowerCase();
        return title.startsWith('payment') ? 'payment' : title.startsWith('class') || title.startsWith('upcoming java class') ? 'class' : title.startsWith('new learning materials') ? 'materials' : title.startsWith('course access') ? 'access' : 'other';
    }
    function renderNoticeHistory() {
        const list = $('instructorNoticeHistory');
        list.replaceChildren();
        const q = $('noticeSearch').value.trim().toLowerCase(), type = $('noticeType').value;
        const rows = [...data.notifications].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).filter(n => (n.title + ' ' + n.message).toLowerCase().includes(q) && (type === 'all' || noticeCategory(n) === type));
        const visible = pageRows('notice', rows, renderNoticeHistory);
        if (!rows.length) {
            empty(list, 'No matching notifications.');
            return;
        }
        tableRows(list, ['Subject', 'Recipients', 'Date (ET)', 'Actions'], visible.map(n => [n.title, `${n.recipientCount} recipient(s)`, stamp(n.createdAt), button('View', () => details(n.title, [element('p', `${n.recipientCount} recipient(s) · ${stamp(n.createdAt)} (Montreal time)`, 'small text-muted'), element('p', n.message, 'teaching-prewrap mb-0')]), 'btn teaching-secondary btn-sm')]), 'Notification history');
    }
    function render() {
        renderOverview();
        renderStudents();
        renderGroup();
        renderPaymentSettings();
        renderLessons();
        const options = data.students.map(s => ({ value: s.email, label: `${s.name} — ${s.email}` }));
        replaceOptions($('noticeStudent'), options, $('noticeStudent').value);
        const selected = $('paymentStudent').value;
        const query = $('paymentStudentSearch').value.trim().toLowerCase();
        replaceOptions($('paymentStudent'), options.filter(o => o.label.toLowerCase().includes(query)), selected);
        renderPayments();
        renderAvailability();
        renderNoticeHistory();
        audienceChanged();
    }
    async function load() {
        data = await api('/api/instructor/overview');
        render();
        $('instructorLoading').hidden = true;
        $('instructorApp').hidden = false;
    }
    async function mutate(url, method, payload, after) {
        if (busy)
            return false;
        busy = true;
        const app = $('instructorApp');
        app.setAttribute('aria-busy', 'true');
        const buttons = [...document.querySelectorAll('#instructorApp button:not(:disabled), #instructorApp input:not(:disabled), #instructorApp textarea:not(:disabled), #instructorApp select:not(:disabled), dialog[open] button:not(:disabled), dialog[open] input:not(:disabled), dialog[open] textarea:not(:disabled), dialog[open] select:not(:disabled)')];
        buttons.forEach(b => b.disabled = true);
        let result;
        try {
            result = await api(url, method, payload);
            if (after)
                after();
            try {
                await load();
                notice('instructorNotice', result.message);
            }
            catch {
                app.hidden = true;
                $('instructorLoading').hidden = false;
                $('instructorLoading').textContent = 'Change saved. Refresh the page to reload your teaching data.';
                notice('instructorNotice', 'Change saved, but the overview could not reload. Refresh the page.', true);
            }
            return true;
        }
        catch (e) {
            const dialog = document.querySelector('dialog[open]');
            const local = dialog?.querySelector('.teaching-notice');
            if (local)
                notice(local.id, e.message, true);
            else {
                if (dialog)
                    dialog.close();
                notice('instructorNotice', e.message, true);
            }
            return false;
        }
        finally {
            buttons.forEach(b => b.disabled = false);
            app.removeAttribute('aria-busy');
            busy = false;
        }
    }
    for (const id of ['studentSearch', 'studentFilter', 'studentAccessFilter', 'studentSort'])
        $(id).addEventListener(id === 'studentSearch' ? 'input' : 'change', () => {
            resetPage('student');
            renderStudents();
        });
    for (const [id, key, render, event] of [['sessionFilter', 'session', renderScheduleList, 'change'], ['lessonFilter', 'lesson', renderLessonList, 'change'], ['availabilitySearch', 'availability', renderAvailability, 'input'], ['noticeSearch', 'notice', renderNoticeHistory, 'input'], ['noticeType', 'notice', renderNoticeHistory, 'change']])
        $(id).addEventListener(event, () => {
            resetPage(key);
            render();
        });
    $('paymentStudentSearch').addEventListener('input', () => populatePaymentStudents());
    $('composeNotice').addEventListener('click', () => {
        notice('composeDialogNotice', '');
        openDialog('composeDialog');
    });
    $('paymentGroup').addEventListener('change', renderPaymentSettings);
    $('classGroup').addEventListener('change', () => {
        resetPage('session');
        renderGroup();
    });
    $('classLesson').addEventListener('change', renderSession);
    $('lessonNumber').addEventListener('change', renderLesson);
    $('paymentStudent').addEventListener('change', () => {
        resetPage('payment');
        renderPayments();
    });
    $('noticeAudience').addEventListener('change', audienceChanged);
    // Each settings form preserves the other saved settings for its selected group.
    $('groupForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (busy)
            return;
        const g = data.groups.find(g => g.id === $('classGroup').value);
        await mutate('/api/instructor/groups/' + g.id, 'PUT', { zoomUrl: $('zoomUrl').value, rateCents: g.rateCents, interacEmail: g.interacEmail });
    });
    $('paymentSettingsForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (busy)
            return;
        try {
            const g = data.groups.find(g => g.id === $('paymentGroup').value), rate = $('lessonRate').value;
            await mutate('/api/instructor/groups/' + g.id, 'PUT', { zoomUrl: g.zoomUrl, rateCents: rate ? amount(rate) : null, interacEmail: $('interacEmail').value });
        }
        catch (err) {
            notice('instructorNotice', err.message, true);
        }
    });
    $('sessionForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (busy)
            return;
        const payload = { date: $('classDate').value, start: $('classStart').value, end: $('classEnd').value, cancelled: $('classCancelled').checked };
        const url = '/api/instructor/sessions/' + $('classGroup').value + '/' + $('classLesson').value;
        if (!await ask(payload.cancelled ? 'Cancel this class and notify enrolled students?' : 'Save the updated class schedule? Enrolled students will receive a notification if it changed.', 'Save schedule'))
            return;
        await mutate(url, 'PUT', payload, () => $('sessionEditDialog').close());
    });
    $('lessonForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (busy)
            return;
        const payload = { title: $('lessonTitle').value, notes: $('lectureNotesUrl').value, exercises: $('exercisesUrl').value, recordings: { 'group-a': $('videoAUrl').value, 'group-b': $('videoBUrl').value } };
        await mutate('/api/instructor/lessons/' + $('lessonNumber').value, 'PUT', payload, () => $('lessonEditDialog').close());
    });
    $('recordPaymentForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (busy)
            return;
        try {
            const s = selectedStudent('paymentStudent'), payload = { email: s.email, groupId: s.groupId, period: Number($('paymentPeriod').value), amountCents: amount($('paymentAmount').value), paidOn: $('paymentDate').value, notes: $('paymentNotes').value };
            const signature = JSON.stringify(payload);
            if (paymentDraft?.signature !== signature)
                paymentDraft = { signature, id: crypto.randomUUID() };
            payload.requestId = paymentDraft.id;
            if (!await ask(`Record ${money(payload.amountCents)} received from ${s.name} for period ${payload.period}? Verify the Interac transfer before confirming.`, 'Record payment'))
                return;
            await mutate('/api/instructor/payments', 'POST', payload, () => {
                paymentDraft = null;
                $('paymentAmount').value = '';
                $('paymentNotes').value = '';
            });
        }
        catch (err) {
            notice('instructorNotice', err.message, true);
        }
    });
    $('notificationForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (busy)
            return;
        const payload = { audience: $('noticeAudience').value, email: $('noticeStudent').value, groupId: $('noticeGroup').value, title: $('noticeTitle').value, message: $('noticeMessage').value };
        if (!await ask('Send this in-app notification to the selected audience?', 'Send notification'))
            return;
        await mutate('/api/instructor/notifications', 'POST', payload, () => {
            $('noticeTitle').value = '';
            $('noticeMessage').value = '';
            $('composeDialog').close();
            resetPage('notice');
        });
    });
    $('instructorLogout').addEventListener('click', async () => {
        if (busy)
            return;
        busy = true;
        $('instructorLogout').disabled = true;
        try {
            await api('/api/logout', 'POST');
            window.location.replace('/login.html');
        }
        catch (e) {
            notice('instructorNotice', e.message, true);
            busy = false;
            $('instructorLogout').disabled = false;
        }
    });
    // Reload after restoring a page from browser history to avoid stale private information.
    window.addEventListener('pageshow', e => {
        if (e.persisted)
            window.location.reload();
    });
    Promise.all([api('/api/me'), load()]).then(([u]) => {
        $('dashboard-title').textContent = `Hi, ${u.name}!`;
    }).catch(e => {
        $('instructorLoading').textContent = 'Unable to load the instructor dashboard. Refresh the page.';
        notice('instructorNotice', e.message, true);
    });
})();
