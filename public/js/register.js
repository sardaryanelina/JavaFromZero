// Access the registration form using its HTML ID.
const registerForm = document.getElementById("register-form");

// Listen for the registration form submission.
registerForm.addEventListener("submit", (event) => {

    // Prevent the browser's default form submission and page reload.
    event.preventDefault();

    // Temporarily verify that the form submission is detected.
    console.log("Registration form submitted.");

});