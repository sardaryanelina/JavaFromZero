// Access the login form using its HTML ID.
const loginForm = document.getElementById("login-form");
let loginPending = false;

// Show the one-time success message after registration.
authUI.showRegistrationSuccess();

// Listen for the login form submission.
loginForm.addEventListener("submit", async (event) => {

    // Prevent the browser's default form submission and page reload.
    event.preventDefault();

    // Prevent accidental duplicate requests.
    if (loginPending) return;
    authUI.clearError();

    // Retrieve the student's login credentials.
    const email = document.getElementById("email").value;
    const password = document.getElementById("password").value;

    loginPending = true;
    authUI.setBusy(loginForm, true, "Logging in...");
    let redirecting = false;
    let errorMessage = "";

    try {
        // Send the login credentials to the existing backend API as JSON.
        const response = await fetch("/api/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: email, password: password })
        });

        if (!response.ok) {
            // Display the server's error message if login fails.
            errorMessage = await authUI.readError(response, "Unable to complete login. Please try again later.");
        } else {
            // Confirm that the response is valid JSON before reporting success.
            const data = await response.json();
            if (!data || typeof data.message !== "string") {
                throw new Error("Unexpected authentication response.");
            }

            // Redirect the authenticated student to the dashboard.
            redirecting = true;
            window.location.href = "dashboard.html";
        }
    } catch (error) {
        // Handle network errors without exposing credentials or server details.
        redirecting = false;
        errorMessage = "Unable to complete login. Please try again later.";
    } finally {
        if (!redirecting) {
            loginPending = false;
            authUI.setBusy(loginForm, false, "Log in");
            if (errorMessage) authUI.showError(errorMessage);
        }
    }
});

// Restore the form if the browser returns to a cached page.
window.addEventListener("pageshow", event => {
    if (event.persisted) {
        loginPending = false;
        authUI.setBusy(loginForm, false, "Log in");
    }
});
