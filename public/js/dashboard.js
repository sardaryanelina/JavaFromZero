// Access the dashboard heading and logout button.
const dashboardTitle = document.getElementById("dashboard-title");
const logoutButton = document.getElementById("logout-btn");

// Retrieve the authenticated student's information.
fetch("/api/me")
    .then(response => {

        // Redirect to login if the session is no longer valid.
        if (response.status === 401) {
            window.location.replace("/login.html");
            return;
        }

        // Handle unsuccessful server responses.
        if (!response.ok) {
            throw new Error("Unable to retrieve student information.");
        }

        return response.json();
    })
    .then(user => {

        // Personalize the dashboard greeting.
        if (user) {
            dashboardTitle.textContent = `Hi, ${user.name}!`;
        }
    })
    .catch(error => {
        console.error("Dashboard error:", error);
        alert("Unable to load student information.");
    });

// Listen for clicks on the logout button.
logoutButton.addEventListener("click", () => {

    // Do not interrupt an active selection change.
    if (isBusy) {
        return;
    }

    // Send a logout request to the backend.
    fetch("/api/logout", {
        method: "POST"
    })
        .then(response => {

            // Handle unsuccessful logout requests.
            if (!response.ok) {
                throw new Error("Logout failed.");
            }

            // Redirect the student after successful logout.
            window.location.replace("/login.html");
        })
        .catch(error => {
            console.error("Logout error:", error);
            alert("Unable to log out. Please try again.");
        });
});

// Access the class selection buttons and schedule modal content.
const selectGroupA = document.getElementById("selectGroupA");
const selectGroupB = document.getElementById("selectGroupB");
const scheduleContent = document.getElementById("scheduleContent");
const summaryState = document.getElementById("schedule-summary-state");
const summaryHeading = document.getElementById("schedule-summary-heading");
const summaryDescription = document.getElementById("schedule-summary-description");
const summaryDetails = document.getElementById("schedule-summary-details");
const summaryDays = document.getElementById("schedule-summary-days");
const summaryTime = document.getElementById("schedule-summary-time");
const summaryDateRow = document.getElementById("schedule-summary-date-row");
const summaryDate = document.getElementById("schedule-summary-date");
const summaryAction = document.getElementById("schedule-summary-action");
const selectionTitle = document.getElementById("availableClassesModalTitle");
const selectionDescription = document.getElementById("classSelectionDescription");
const availabilityDescription = document.getElementById("availabilityDescription");

// Preserve the original empty schedule content.
const emptySchedule = scheduleContent.innerHTML;

// Access the availability form and its controls.
const availabilityForm = document.getElementById("classAvailabilityForm");
const toggleAvailability = document.getElementById("toggleAvailability");
const submitAvailability = document.getElementById("submitAvailability");
const withdrawAvailability = document.getElementById("withdrawAvailability");
const availabilityStatus = document.getElementById("availabilityStatus");

// Store the student's current selections and request state.
let availableClasses = [];
let currentEnrollment = null;
let currentAvailability = null;
let selectionsLoaded = false;
let isBusy = false;

// Sends a request to the backend and handles transition confirmations.
async function enrollmentRequest(url, options = {}) {

    const response = await fetch(url, options);

    // Redirect to login if the session has expired.
    if (response.status === 401) {
        window.location.replace("/login.html");
        throw new Error("Authentication required.");
    }

    const data = await response.json();

    // Handle transitions that require student confirmation.
    if (response.status === 409 &&
        data.requiresConfirmation === true &&
        options.method === "POST") {

        // Prevent repeated confirmation requests.
        const body = JSON.parse(options.body);

        if (body.confirmTransition !== true) {

            // Ask the student before replacing an existing selection.
            if (!confirm(data.message + "\n\nDo you wish to continue?")) {
                return null;
            }

            // Resend the request with explicit confirmation.
            return enrollmentRequest(url, {
                ...options,
                body: JSON.stringify({
                    ...body,
                    confirmTransition: true
                })
            });
        }
    }

    // Handle unsuccessful server responses.
    if (!response.ok) {
        const error = new Error(data.message || "Unable to complete the request.");
        error.status = response.status;
        throw error;
    }

    return data;
}

// Converts the selected AM/PM time to the backend's HH:MM format.
function readTime(prefix) {
    const hour = document.getElementById(prefix + "Hour").value;
    const minute = document.getElementById(prefix + "Minute").value;
    const period = document.getElementById(prefix + "Period").value;

    if (!hour || !minute || !period) {
        return "";
    }

    const hour24 = Number(hour) % 12 + (period === "PM" ? 12 : 0);
    return String(hour24).padStart(2, "0") + ":" + minute;
}

// Restores a saved 24-hour time in the AM/PM dropdowns.
function restoreTime(prefix, time) {
    const [hour, minute] = time.split(":");
    const hour24 = Number(hour);

    document.getElementById(prefix + "Hour").value = String(hour24 % 12 || 12);
    document.getElementById(prefix + "Minute").value = minute;
    document.getElementById(prefix + "Period").value = hour24 >= 12 ? "PM" : "AM";
}

// Formats saved times for the schedule summary.
function formatTime(time) {
    const [hour, minute] = time.split(":");
    const hour24 = Number(hour);
    return `${hour24 % 12 || 12}:${minute} ${hour24 >= 12 ? "PM" : "AM"}`;
}

// Prevents simultaneous selection changes while loading or saving.
function updateControls() {
    const disabled = isBusy || !selectionsLoaded;

    selectGroupA.disabled = disabled || !availableClasses.some(item => item.id === "group-a") ||
        currentEnrollment?.classId === "group-a";
    selectGroupB.disabled = disabled || !availableClasses.some(item => item.id === "group-b") ||
        currentEnrollment?.classId === "group-b";
    summaryAction.disabled = disabled;
    toggleAvailability.disabled = disabled;
    logoutButton.disabled = isBusy;

    availabilityForm.querySelectorAll("input, select, textarea, button")
        .forEach(control => {
            control.disabled = disabled;
        });

    scheduleContent.querySelectorAll("button").forEach(button => {
        button.disabled = disabled;
    });
}

// Formats the class start date consistently in every schedule view.
function formatClassDate(date) {
    return new Date(date + "T00:00:00").toLocaleDateString("en-CA", {
        year: "numeric",
        month: "long",
        day: "numeric"
    });
}

// Updates the dashboard summary using the same saved selection as the dialogs.
function renderScheduleSummary(hasError = false) {
    const selectedClass = availableClasses.find(item => item.id === currentEnrollment?.classId);

    // Clear details from the previous selection before displaying the new state.
    summaryDescription.hidden = true;
    summaryDetails.hidden = true;
    summaryDateRow.hidden = true;
    summaryDays.textContent = "";
    summaryTime.textContent = "";
    summaryDate.textContent = "";
    summaryDescription.textContent = "";
    summaryAction.hidden = hasError;
    summaryAction.dataset.bsTarget = "#availableClassesModal";

    if (hasError) {
        summaryState.dataset.state = "error";
        summaryState.textContent = "Unavailable";
        summaryHeading.textContent = "Unable to load your schedule";
        summaryDescription.textContent = "Please refresh the page to try again.";
        summaryDescription.hidden = false;
        return;
    }

    if (currentAvailability) {
        summaryState.dataset.state = "waiting";
        summaryState.textContent = "Request submitted";
        summaryHeading.textContent = "Waiting for another class";
        summaryDescription.textContent = "Your availability request is saved. We'll contact you if a suitable class becomes available.";
        summaryDescription.hidden = false;
        summaryDays.textContent = currentAvailability.days.join(", ");
        summaryTime.textContent = `${formatTime(currentAvailability.startTime)} – ${formatTime(currentAvailability.endTime)} (Montreal time)`;
        summaryDetails.hidden = false;
        summaryAction.textContent = "Manage availability";
    } else if (selectedClass) {
        summaryState.dataset.state = "enrolled";
        summaryState.textContent = "Enrolled";
        summaryHeading.textContent = `${selectedClass.group} — ${selectedClass.name}`;
        summaryDays.textContent = selectedClass.days;
        summaryTime.textContent = `${selectedClass.time} (Montreal time)`;
        summaryDate.textContent = `Starts ${formatClassDate(selectedClass.startDate)}`;
        summaryDateRow.hidden = false;
        summaryDetails.hidden = false;
        summaryAction.textContent = "Manage schedule";
        summaryAction.dataset.bsTarget = "#scheduleModal";
    } else {
        summaryState.dataset.state = "new";
        summaryState.textContent = "Not enrolled";
        summaryHeading.textContent = "Ready to begin?";
        summaryDescription.textContent = "Choose a class that fits your schedule to begin learning Java.";
        summaryDescription.hidden = false;
        summaryAction.textContent = "Browse available classes";
    }
}

// Displays the current class, waiting status or initial schedule.
function renderSchedule() {
    const selectedClass = availableClasses.find(
        item => item.id === currentEnrollment?.classId
    );

    // Display the original schedule for a student with no selection.
    if (!selectedClass && !currentAvailability) {
        scheduleContent.innerHTML = emptySchedule;
        return;
    }

    // Display the student's saved availability instead of an enrollment.
    if (currentAvailability) {
        scheduleContent.innerHTML = `
            <i class="bi bi-clock-history fs-1 schedule-icon" aria-hidden="true"></i>
            <h3 class="fs-5 mt-3">Waiting for another class</h3>
            <p class="text-muted">Your availability request is saved.
                We'll contact you if a suitable class becomes available.</p>
            <p class="mb-1" id="savedAvailabilityDays"></p>
            <p class="mb-4" id="savedAvailabilityTime"></p>
            <button type="button" class="btn auth-btn"
                data-bs-toggle="modal" data-bs-target="#availableClassesModal">
                Manage selection
            </button>
        `;

        document.getElementById("savedAvailabilityDays").textContent =
            currentAvailability.days.join(", ");
        document.getElementById("savedAvailabilityTime").textContent =
            `${formatTime(currentAvailability.startTime)} – ${formatTime(currentAvailability.endTime)} (Montreal time)`;
        return;
    }

    // Display the student's selected class.
    scheduleContent.innerHTML = `
        <i class="bi bi-calendar-check fs-1 schedule-icon" aria-hidden="true"></i>
        <h3 class="fs-5 mt-3" id="selectedClassName"></h3>
        <p class="mb-1" id="selectedClassDays"></p>
        <p class="mb-1" id="selectedClassTime"></p>
        <p class="mb-4" id="selectedClassDate"></p>
        <div class="d-flex flex-wrap justify-content-center
            align-items-stretch gap-2 schedule-actions">
            <button type="button" class="btn auth-btn"
                data-bs-toggle="modal" data-bs-target="#availableClassesModal">
                Change class
            </button>
            <button type="button" class="btn btn-outline-danger" id="cancelEnrollment">
                Cancel enrollment
            </button>
        </div>
    `;

    // Insert class information safely as text.
    document.getElementById("selectedClassName").textContent =
        `${selectedClass.group} - ${selectedClass.name}`;
    document.getElementById("selectedClassDays").textContent = selectedClass.days;
    document.getElementById("selectedClassTime").textContent =
        `${selectedClass.time} (Montreal time)`;

    // Format the starting date for a more readable display.
    const formattedDate = formatClassDate(selectedClass.startDate);

    document.getElementById("selectedClassDate").textContent = `Starts ${formattedDate}`;
    document.getElementById("cancelEnrollment").addEventListener("click", cancelEnrollment);
}

// Updates the class selection options and restores saved availability.
function renderSelections() {
    selectionTitle.textContent = currentEnrollment ? "Change class" : "Available classes";
    selectionDescription.textContent = currentEnrollment
        ? "Choose a different class or request another class time."
        : "Choose a class that fits your schedule.";

    // Populate the existing group options from the backend rather than duplicate dates in HTML.
    for (const letter of ["A", "B"]) {
        const item = availableClasses.find(group => group.id === `group-${letter.toLowerCase()}`);
        document.getElementById(`group${letter}Card`).hidden = !item;
        if (item) {
            document.getElementById(`group${letter}Name`).textContent = `${item.group} - ${item.name}`;
            document.getElementById(`group${letter}Days`).textContent = item.days;
            document.getElementById(`group${letter}Time`).textContent = `${item.time} (Montreal time)`;
            document.getElementById(`group${letter}Date`).textContent = `Starts ${formatClassDate(item.startDate)}`;
        }
    }

    // Keep the current class visible but prevent selecting it again.
    for (const [button, id, group] of [
        [selectGroupA, "group-a", "Group A"],
        [selectGroupB, "group-b", "Group B"]
    ]) {
        button.textContent = currentEnrollment?.classId === id
            ? "Currently enrolled"
            : currentEnrollment ? `Switch to ${group}` : `Select ${group}`;
    }

    availabilityDescription.textContent = currentEnrollment
        ? "Neither group works for your schedule anymore? Share your availability, and we'll contact you if a suitable class becomes available."
        : currentAvailability
            ? "Your request is saved. Update your availability or select an available class."
            : "Neither of these classes fits your schedule? Share your availability, and we'll contact you if a suitable class becomes available.";

    // Clear the form before restoring the saved information.
    availabilityForm.reset();
    toggleAvailability.textContent = currentAvailability ? "Manage my availability" : "Choose my availability";
    submitAvailability.textContent = currentAvailability ? "Update availability" : "Submit availability";
    withdrawAvailability.classList.toggle("d-none", !currentAvailability);
    availabilityStatus.textContent = currentAvailability ? "Your availability request is saved." : "";

    if (currentAvailability) {
        availabilityForm.querySelectorAll('input[name="days"]').forEach(checkbox => {
            checkbox.checked = currentAvailability.days.includes(checkbox.value);
        });
        restoreTime("start", currentAvailability.startTime);
        restoreTime("end", currentAvailability.endTime);
        document.getElementById("availabilityNotes").value = currentAvailability.notes;

        // Legacy requests may contain minutes outside the new 15-minute intervals.
        if (!readTime("start") || !readTime("end")) {
            availabilityStatus.textContent += " Please reselect the minutes before updating.";
        }
    }
}

// Refreshes both selections before enabling any student actions.
async function refreshStudentSelections() {
    selectionsLoaded = false;
    updateControls();

    try {
        const [classes, enrollmentData, availabilityData] = await Promise.all([
            enrollmentRequest("/api/classes"),
            enrollmentRequest("/api/enrollment"),
            enrollmentRequest("/api/availability")
        ]);

        availableClasses = classes;
        currentEnrollment = enrollmentData.enrollment;
        currentAvailability = availabilityData.availability;

        // Stop if the backend reports conflicting or unknown records.
        if ((currentEnrollment && currentAvailability) ||
            (currentEnrollment && !availableClasses.some(item => item.id === currentEnrollment.classId))) {
            throw new Error("Conflicting or unknown student selection.");
        }

        renderSchedule();
        renderSelections();
        renderScheduleSummary();
        selectionsLoaded = true;
        return true;

    } catch (error) {
        console.error("Student selection loading error:", error);
        renderScheduleSummary(true);
        scheduleContent.textContent = "Unable to load your schedule. Please refresh the page.";
        availabilityStatus.textContent = "Unable to load your selections. Please refresh the page.";
        return false;

    } finally {
        updateControls();
    }
}

// Returns the student to My schedule after a successful selection change.
function showSchedule() {
    const selectionModal = document.getElementById("availableClassesModal");

    if (selectionModal.classList.contains("show")) {
        selectionModal.addEventListener("hidden.bs.modal", () => {
            bootstrap.Modal.getOrCreateInstance(
                document.getElementById("scheduleModal")
            ).show();
        }, { once: true });
        bootstrap.Modal.getOrCreateInstance(selectionModal).hide();
    }
}

// Executes a selection change and refreshes both states after success.
async function changeSelection(url, method, body) {
    if (isBusy || !selectionsLoaded) {
        return;
    }

    isBusy = true;
    updateControls();

    try {
        const options = { method: method };
        if (body) {
            options.headers = { "Content-Type": "application/json" };
            options.body = JSON.stringify(body);
        }

        const data = await enrollmentRequest(url, options);

        // Preserve the current selection and form values if confirmation was cancelled.
        if (!data) {
            return;
        }

        const refreshed = await refreshStudentSelections();
        if (refreshed) {
            alert(data.message);
            showSchedule();
        } else {
            alert(data.message + " Please refresh the page to see your current selection.");
        }

    } catch (error) {
        console.error("Student selection error:", error);
        alert(error.message);

        // A stale selection or uncertain server response requires a fresh read.
        // Validation errors leave the student's form values unchanged.
        if (error.status !== 400) {
            await refreshStudentSelections();
        }

    } finally {
        isBusy = false;
        updateControls();
    }
}

// Creates or updates the student's class enrollment.
async function selectClass(classId) {
    if (isBusy || !selectionsLoaded || currentEnrollment?.classId === classId) {
        return;
    }

    // Ask for confirmation before switching between existing classes.
    if (currentEnrollment && !confirm("Are you sure you want to change your class?")) {
        return;
    }

    const method = currentEnrollment ? "PUT" : "POST";
    await changeSelection("/api/enrollment", method, { classId: classId });
}

// Cancels the student's current class enrollment.
async function cancelEnrollment() {
    if (isBusy || !selectionsLoaded || !currentEnrollment) {
        return;
    }

    if (confirm("Are you sure you want to cancel your enrollment?")) {
        await changeSelection("/api/enrollment", "DELETE");
    }
}

// Connect the class selection buttons.
selectGroupA.addEventListener("click", () => selectClass("group-a"));
selectGroupB.addEventListener("click", () => selectClass("group-b"));

// Handles availability form submission.
availabilityForm.addEventListener("submit", async event => {
    event.preventDefault();

    if (isBusy || !selectionsLoaded) {
        return;
    }

    // Retrieve the selected days, converted times and optional notes.
    const days = Array.from(
        availabilityForm.querySelectorAll('input[name="days"]:checked')
    ).map(checkbox => checkbox.value);
    const startTime = readTime("start");
    const endTime = readTime("end");
    const notes = document.getElementById("availabilityNotes").value;

    // Validate the selection before sending it to the backend.
    if (days.length === 0) {
        alert("Please select at least one preferred day.");
        return;
    }

    if (!startTime || !endTime || startTime >= endTime) {
        alert("Please provide a valid start and end time.");
        return;
    }

    const method = currentAvailability ? "PUT" : "POST";
    await changeSelection("/api/availability", method, { days, startTime, endTime, notes });
});

// Allows the student to withdraw an existing availability request.
withdrawAvailability.addEventListener("click", async () => {
    if (isBusy || !selectionsLoaded || !currentAvailability) {
        return;
    }

    if (confirm("Are you sure you want to withdraw your availability request?")) {
        await changeSelection("/api/availability", "DELETE");
    }
});

// Open saved availability automatically; otherwise keep the optional form collapsed.
document.getElementById("availableClassesModal").addEventListener("shown.bs.modal", () => {
    if (!selectionsLoaded || isBusy) {
        return;
    }

    const collapse = bootstrap.Collapse.getOrCreateInstance(
        document.getElementById("availabilityForm"), { toggle: false }
    );

    if (currentAvailability) {
        collapse.show();
    } else {
        collapse.hide();
    }
});

// Load the student's current selections when the dashboard opens.
scheduleContent.textContent = "Loading your schedule...";
refreshStudentSelections();
