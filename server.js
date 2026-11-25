// require() loads the Express package we installed using npm.
const express = require("express");

// This creates an Express application that will handle requests from the browser.
const app = express();

// Port on which the Express server listens.
const PORT = 3000;

// Allows Express to read JSON data sent in HTTP requests.
app.use(express.json());

// app.use() registers functionality that Express uses when handling requests
// express.static() allows Express to serve files such as HTML, CSS, JavaScript, and images.
app.use(express.static("public"));

// Handles registration requests sent to /api/register.
app.post("/api/register", (req, res) => {

    // Read the student's information from the request body.
    const { name, email, password } = req.body;

    // Temporary test logging. Never log passwords.
    console.log("Registration request received for:", email);

    // Send a response back to the browser.
    res.json({ message: "Registration request received successfully!" });
});

// app.listen() starts the server. The arrow function () => { ... } runs when the server starts listening.
app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
});