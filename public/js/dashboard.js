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
