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

    // Send the registration information to the backend API.
    fetch("/api/register", {

        // Use POST because we are creating a new student account.
        method: "POST",

        // Inform the server that the request body contains JSON data.
        headers: {
            "Content-Type": "application/json"
        },

        // Convert the registration information into a JSON string.
        body: JSON.stringify({
            name: name,
            email: email,
            password: password
        })

    })
        .then(response => {
            return response.json().then(data => {
                // Display the server's error message if registration fails.
                if (!response.ok) {
                    alert(data.message);
                } else {
                    // Inform the student that the account was created successfully.
                    alert("Your account has been created successfully!");

                    // Redirect the student to the login page.
                    window.location.href = "login.html";
                }
            });
        })
        .catch(error => {
            // Handle network errors and unexpected response-processing errors.
            console.error("Registration error:", error);

            alert("Unable to complete registration. Please try again later.");
        });

});