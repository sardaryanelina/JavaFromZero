// Loads Express for handling HTTP requests and responses.
const express = require("express");

// Hashes and verifies user passwords securely.
const bcrypt = require("bcrypt");

// Provides file system operations for reading and writing student data.
const fs = require("fs");

// Constructs file and directory paths across operating systems.
const path = require("path");

// This creates an Express application that will handle requests from the browser.
const app = express();

// Port on which the Express server listens.
const PORT = 3000;

// Store student records outside the public directory
// to prevent direct access through the browser.
const DATA_DIR = path.join(__dirname, "data");
const USERS_FILE = path.join(DATA_DIR, "users.json");

// Create the data directory if it does not exist.
if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR);
}

// Initialize an empty user list if the file does not exist.
if (!fs.existsSync(USERS_FILE)) {
    fs.writeFileSync(USERS_FILE, "[]");
}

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