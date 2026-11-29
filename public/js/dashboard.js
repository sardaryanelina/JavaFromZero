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

// Preserve the original empty schedule content.
const emptySchedule = scheduleContent.innerHTML;

// Store available classes and the student's current enrollment.
let availableClasses = [];
let currentEnrollment = null;

// Sends a request to the backend and returns the JSON response.
async function enrollmentRequest(url, options = {}) {

    const response = await fetch(url, options);

    // Redirect to login if the session has expired.
    if (response.status === 401) {
        window.location.replace("/login.html");
        throw new Error("Authentication required.");
    }

    const data = await response.json();

    // Handle unsuccessful server responses.
    if (!response.ok) {
        throw new Error(data.message);
    }

    return data;
}

// Updates the schedule modal and class selection buttons.
function renderSchedule() {

    // Determine which class the student has selected.
    const selectedClass = availableClasses.find(
        item => item.id === currentEnrollment?.classId
    );

    // Update the Group A button.
    selectGroupA.disabled = currentEnrollment?.classId === "group-a";

    selectGroupA.textContent = selectGroupA.disabled
        ? "Currently enrolled"
        : currentEnrollment
            ? "Switch to Group A"
            : "Select Group A";

    // Update the Group B button.
    selectGroupB.disabled = currentEnrollment?.classId === "group-b";

    selectGroupB.textContent = selectGroupB.disabled
        ? "Currently enrolled"
        : currentEnrollment
            ? "Switch to Group B"
            : "Select Group B";

    // Display the original schedule if no enrollment exists.
    if (!selectedClass) {
        scheduleContent.innerHTML = emptySchedule;
        return;
    }

    // Display the student's selected class.
    scheduleContent.innerHTML = `
       <i class="bi bi-calendar-check fs-1 schedule-icon"
            aria-hidden="true"></i>

        <h3 class="fs-5 mt-3" id="selectedClassName"></h3>

        <p class="mb-1" id="selectedClassDays"></p>
        <p class="mb-1" id="selectedClassTime"></p>
        <p class="mb-4" id="selectedClassDate"></p>

       <div class="d-flex flex-wrap justify-content-center
            align-items-stretch gap-2 schedule-actions">

            <button type="button" class="btn auth-btn"
                data-bs-toggle="modal"
                data-bs-target="#availableClassesModal">
                Change class
            </button>

            <button type="button" class="btn btn-outline-danger"
                id="cancelEnrollment">
                Cancel enrollment
            </button>

        </div>
    `;

    // Insert class information safely as text.
    document.getElementById("selectedClassName").textContent =
        `${selectedClass.group} - ${selectedClass.name}`;

    document.getElementById("selectedClassDays").textContent =
        selectedClass.days;

    document.getElementById("selectedClassTime").textContent =
        `${selectedClass.time} (Montreal time)`;

    // Format the starting date for a more readable display.
    const formattedDate = new Date(
        selectedClass.startDate + "T00:00:00"
    ).toLocaleDateString("en-CA", {
        year: "numeric",
        month: "long",
        day: "numeric"
    });

    document.getElementById("selectedClassDate").textContent =
        `Starts ${formattedDate}`;

    // Connect the newly created cancellation button.
    document.getElementById("cancelEnrollment")
        .addEventListener("click", cancelEnrollment);
}

// Retrieves available classes and the student's enrollment.
async function loadEnrollment() {

    try {
        availableClasses = await enrollmentRequest("/api/classes");

        const data = await enrollmentRequest("/api/enrollment");

        currentEnrollment = data.enrollment;

        // Display the student's current schedule.
        renderSchedule();

    } catch (error) {
        console.error("Enrollment loading error:", error);
        alert("Unable to load class information.");
    }
}

// Creates or updates the student's class enrollment.
async function selectClass(classId) {

    // Ask for confirmation before changing an existing enrollment.
    if (currentEnrollment &&
        !confirm("Are you sure you want to change your class?")) {
        return;
    }

    // Prevent repeated clicks while processing the request.
    selectGroupA.disabled = true;
    selectGroupB.disabled = true;

    try {
        // Use PUT for an existing enrollment and POST for a new one.
        const method = currentEnrollment ? "PUT" : "POST";

        const data = await enrollmentRequest("/api/enrollment", {
            method: method,
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ classId: classId })
        });

        // Store the updated enrollment returned by the server.
        currentEnrollment = data.enrollment;

        alert(data.message);

    } catch (error) {
        console.error("Class selection error:", error);
        alert(error.message);

    } finally {
        // Refresh the schedule and button states.
        await loadEnrollment();
    }
}

// Cancels the student's current class enrollment.
async function cancelEnrollment() {

    // Ask the student to confirm cancellation.
    if (!confirm("Are you sure you want to cancel your enrollment?")) {
        return;
    }

    const cancelButton = document.getElementById("cancelEnrollment");
    cancelButton.disabled = true;

    try {
        const data = await enrollmentRequest("/api/enrollment", {
            method: "DELETE"
        });

        // Remove the enrollment from the frontend state.
        currentEnrollment = null;

        alert(data.message);

    } catch (error) {
        console.error("Cancellation error:", error);
        alert(error.message);

    } finally {
        cancelButton.disabled = false;
        await loadEnrollment();
    }
}

// Connect the class selection buttons.
selectGroupA.addEventListener("click", () => {
    selectClass("group-a");
});

selectGroupB.addEventListener("click", () => {
    selectClass("group-b");
});

// Load the student's enrollment when the dashboard opens.
loadEnrollment();