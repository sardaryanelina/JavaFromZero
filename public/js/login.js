// Access the login form using its HTML ID.
const loginForm = document.getElementById("login-form");

// Listen for the login form submission.
loginForm.addEventListener("submit", (event) => {

    // Prevent the browser's default form submission and page reload.
    event.preventDefault();

    // Retrieve the student's login credentials.
    const email = document.getElementById("email").value;
    const password = document.getElementById("password").value;

    // Send the login credentials to the backend API.
    fetch("/api/login", {

        // Use POST to submit the login credentials.
        method: "POST",

        // Inform the server that the request body contains JSON data.
        headers: {
            "Content-Type": "application/json"
        },

        // Convert the login credentials into a JSON string.
        body: JSON.stringify({
            email: email,
            password: password
        })

    })
        .then(response => {
            return response.json().then(data => {

                // Display the server's error message if login fails.
                if (!response.ok) {
                    alert(data.message);
                } else {

                    // Redirect the authenticated student to the dashboard.
                    window.location.href = "dashboard.html";
                }
            });
        })
        .catch(error => {

            // Handle network errors and unexpected response-processing errors.
            console.error("Login error:", error);

            alert("Unable to complete login. Please try again later.");
        });

});