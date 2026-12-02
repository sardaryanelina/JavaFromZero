// Shared teaching UI helpers. All authorization is performed by the server.
window.platform = (() => {
    const $ = id => document.getElementById(id);
    function element(tag, text, className) {
        const node = document.createElement(tag);
        if (text !== undefined && text !== null)
            node.textContent = String(text);
        if (className)
            node.className = className;
        return node;
    }
    function button(text, handler, className = 'btn teaching-secondary') {
        const b = element('button', text, className);
        b.type = 'button';
        b.addEventListener('click', handler);
        return b;
    }
    function link(text, href, className = 'btn teaching-secondary') {
        const a = element('a', text, className);
        a.href = href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        return a;
    }
    async function api(url, method = 'GET', data) {
        const options = { method, credentials: 'same-origin', cache: 'no-store' };
        if (data !== undefined) {
            options.headers = { 'Content-Type': 'application/json' };
            options.body = JSON.stringify(data);
        }
        const response = await fetch(url, options);
        if (response.status === 401) {
            window.location.replace('/login.html');
            throw new Error('Please log in again.');
        }
        let body;
        try {
            body = await response.json();
        }
        catch {
            throw new Error('The server returned an unexpected response. Please try again.');
        }
        if (!response.ok)
            throw new Error(body.message || 'Unable to complete your request.');
        return body;
    }
    const money = cents => cents === null ? 'Not set' : new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(cents / 100);
    const groupName = id => ({ 'group-a': 'Group A', 'group-b': 'Group B' }[id] || 'Not enrolled');
    const date = value => value ? new Intl.DateTimeFormat('en-CA', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value + 'T00:00:00Z')) : 'Not scheduled';
    const time = value => {
        const [h, m] = value.split(':');
        return `${Number(h) % 12 || 12}:${m} ${Number(h) >= 12 ? 'PM' : 'AM'}`;
    };
    const sessionText = s => s ? `${date(s.date)} · ${time(s.start)}–${time(s.end)} (Montreal time)` : 'No upcoming class';
    const statusName = value => ({ 'not-enrolled': 'Not enrolled', pending: 'Awaiting approval', active: 'Active', suspended: 'Suspended', paid: 'Paid', recorded: 'Payment recorded — fee not set', 'fee-pending': 'Payment details pending', 'due-soon': 'Due soon', overdue: 'Overdue', partial: 'Partially paid', upcoming: 'Upcoming', unscheduled: 'Not scheduled' }[value] || value);
    function notice(id, message, error = false) {
        const n = $(id);
        n.hidden = !message;
        n.textContent = message || '';
        n.classList.toggle('is-error', error);
        n.setAttribute('role', error ? 'alert' : 'status');
        if (message)
            n.focus();
    }
    function openDialog(id) {
        const d = $(id);
        if (!d.open)
            d.showModal();
    }
    // Bind only explicit close buttons; native dialog provides Escape and focus restoration.
    document.querySelectorAll('[data-close-dialog]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
    function replaceOptions(select, items, selected) {
        select.replaceChildren(...items.map(i => {
            const o = element('option', i.label);
            o.value = String(i.value);
            return o;
        }));
        if (items.some(i => String(i.value) === String(selected)))
            select.value = String(selected);
    }
    return { $, element, button, link, api, money, groupName, date, time, sessionText, statusName, notice, openDialog, replaceOptions };
})();
