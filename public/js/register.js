// Access the registration form using its HTML ID.
const registerForm = document.getElementById("register-form");

// Listen for the registration form submission.
registerForm.addEventListener("submit", (event) => {

    // Prevent the browser's default form submission and page reload.
    event.preventDefault();

    // Retrieve the values entered in the registration form.
    const name = document.getElementById("full-name").value;
    const email = document.getElementById("email").value;
    const password = document.getElementById("password").value;
    const confirmPassword = document.getElementById("confirm-password").value;

    // Ensure that the password and confirmation password match.
    if (password !== confirmPassword) {
        alert("Passwords do not match.");
        return;
    }

    // Temporarily verify that the form submission is detected.
    console.log("Registration form submitted.");

    // Temporarily verify that the form values are retrieved.
    console.log("Name:", name);
    console.log("Email:", email);

});