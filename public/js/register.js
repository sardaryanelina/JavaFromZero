// Access the registration form using its HTML ID.
const registerForm = document.getElementById("register-form");
const passwordInput = document.getElementById("password");
const confirmInput = document.getElementById("confirm-password");
const passwordHelp = document.getElementById("password-help");
const passwordMatch = document.getElementById("password-match");
let registrationPending = false;

// Update the password guidance as the student types.
function validatePasswords() {
    const password = passwordInput.value;
    const confirmation = confirmInput.value;
    const longEnough = password.length >= 8;
    const withinLimit = new TextEncoder().encode(password).length <= 72;
    const nonBlank = password.trim().length > 0;
    const valid = longEnough && withinLimit && nonBlank;

    if (!withinLimit) {
        passwordHelp.textContent = "Password must not exceed 72 bytes.";
    } else if (password && !nonBlank) {
        passwordHelp.textContent = "Password cannot contain only spaces.";
    } else if (valid) {
        passwordHelp.textContent = "Password meets the requirements.";
    } else {
        passwordHelp.textContent = "Use at least 8 characters.";
    }

    passwordHelp.classList.toggle("auth-valid", valid);
    passwordHelp.classList.toggle("auth-invalid", Boolean(password) && !valid);
    passwordInput.setAttribute("aria-invalid", String(Boolean(password) && !valid));

    // Do not show an error before the student begins confirming the password.
    const matches = confirmation !== "" && password === confirmation;
    passwordMatch.textContent = confirmation ? (matches ? "Passwords match." : "Passwords do not match.") : "";
    passwordMatch.classList.toggle("auth-valid", matches);
    passwordMatch.classList.toggle("auth-invalid", Boolean(confirmation) && !matches);
    confirmInput.setAttribute("aria-invalid", String(Boolean(confirmation) && !matches));

    return valid && matches;
}

passwordInput.addEventListener("input", validatePasswords);
confirmInput.addEventListener("input", validatePasswords);

// Listen for the registration form submission.
registerForm.addEventListener("submit", async (event) => {

    // Prevent the browser's default form submission and page reload.
    event.preventDefault();

    if (registrationPending) return;
    authUI.clearError();

    // Retrieve the values entered in the registration form.
    const name = document.getElementById("full-name").value;
    const email = document.getElementById("email").value;
    const password = passwordInput.value;
    const confirmPassword = confirmInput.value;

    // Verify both passwords before sending any request to the server.
    if (!validatePasswords()) {
        authUI.showError(password !== confirmPassword
            ? "Passwords do not match."
            : passwordHelp.textContent);
        return;
    }

    registrationPending = true;
    authUI.setBusy(registerForm, true, "Creating account...");
    let redirecting = false;
    let errorMessage = "";

    try {
        // Send the registration information to the existing backend API as JSON.
        const response = await fetch("/api/register", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: name, email: email, password: password })
        });

        if (!response.ok) {
            // Display the server's error message if registration fails.
            errorMessage = await authUI.readError(response, "Unable to complete registration. Please try again later.");
        } else {
            // Confirm that the response is valid JSON before reporting success.
            const data = await response.json();
            if (!data || typeof data.message !== "string") {
                throw new Error("Unexpected authentication response.");
            }

            // Redirect to login with a one-time success message.
            authUI.rememberRegistration();
            redirecting = true;
            window.location.href = "login.html";
        }
    } catch (error) {
        redirecting = false;
        errorMessage = "Unable to complete registration. Please try again later.";
    } finally {
        if (!redirecting) {
            registrationPending = false;
            authUI.setBusy(registerForm, false, "Create account");
            if (errorMessage) authUI.showError(errorMessage);
        }
    }
});

// Restore the form if the browser returns to a cached page.
window.addEventListener("pageshow", event => {
    if (event.persisted) {
        registrationPending = false;
        authUI.setBusy(registerForm, false, "Create account");
        validatePasswords();
    }
});
