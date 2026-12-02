// Shared user interface functions for the login and registration pages.
const authUI = {

    // Display an accessible inline error without using a browser alert.
    showError(message) {
        const error = document.getElementById("auth-error");
        error.textContent = message;
        error.hidden = false;
        error.focus();
    },

    // Remove the previous error before a new submission.
    clearError() {
        const error = document.getElementById("auth-error");
        error.hidden = true;
        error.textContent = "";
    },

    // Disable the submit button and show a loading state during a request.
    setBusy(form, busy, label) {
        const button = form.querySelector('button[type="submit"]');
        button.disabled = busy;
        form.setAttribute("aria-busy", String(busy));
        button.querySelector(".auth-spinner").hidden = !busy;
        button.querySelector("[data-submit-label]").textContent = label;
    },

    // Use the API's JSON error message, with a safe fallback for other responses.
    async readError(response, fallback) {
        try {
            const data = await response.json();
            return typeof data.message === "string" && data.message.trim()
                ? data.message : fallback;
        } catch {
            return fallback;
        }
    },

    // Store only a temporary success indicator, never student credentials.
    rememberRegistration() {
        try {
            sessionStorage.setItem("javafromzero-registration-success", "1");
        } catch {
            // Registration still succeeds if browser storage is unavailable.
        }
    },

    // Display the confirmation once, then remove the temporary indicator.
    showRegistrationSuccess() {
        try {
            if (sessionStorage.getItem("javafromzero-registration-success") === "1") {
                sessionStorage.removeItem("javafromzero-registration-success");
                document.getElementById("registration-success").hidden = false;
            }
        } catch {
            // The login form remains available if browser storage is unavailable.
        }
    }
};

// Each visibility button controls only its associated password field.
document.querySelectorAll("[data-password-toggle]").forEach(button => {
    const input = document.getElementById(button.dataset.passwordToggle);
    const fieldName = input.id === "confirm-password" ? "confirmation password" : "password";

    button.addEventListener("click", () => {
        const showPassword = input.type === "password";
        input.type = showPassword ? "text" : "password";
        button.setAttribute("aria-label", `${showPassword ? "Hide" : "Show"} ${fieldName}`);
        button.querySelector(".auth-eye-slash").toggleAttribute("hidden", !showPassword);
    });
});
