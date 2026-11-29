// Loads environment variables from the .env file.
process.loadEnvFile();

// Loads Express for handling HTTP requests and responses.
const express = require("express");

// Provides server-side session management for student authentication.
const session = require("express-session");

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

// Stores student class selections.
const ENROLLMENTS_FILE = path.join(DATA_DIR, "enrollments.json");

// Stores student requests for alternative class times.
const AVAILABILITY_FILE = path.join(DATA_DIR, "availability.json");

// Defines the available Java course groups.
const CLASSES = [
    {
        id: "group-a",
        name: "Java for Beginners",
        group: "Group A",
        days: "Monday & Thursday",
        time: "7:00–8:00 PM",
        startDate: "2027-01-18"
    },
    {
        id: "group-b",
        name: "Java for Beginners",
        group: "Group B",
        days: "Tuesday & Friday",
        time: "7:00–8:00 PM",
        startDate: "2027-01-19"
    }
];

// Create the data directory if it does not exist.
if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR);
}

// Initialize an empty user list if the file does not exist.
if (!fs.existsSync(USERS_FILE)) {
    fs.writeFileSync(USERS_FILE, "[]");
}

// Initialize an empty enrollment list if the file does not exist.
if (!fs.existsSync(ENROLLMENTS_FILE)) {
    fs.writeFileSync(ENROLLMENTS_FILE, "[]");
}

// Initialize an empty availability request list if the file does not exist.
if (!fs.existsSync(AVAILABILITY_FILE)) {
    fs.writeFileSync(AVAILABILITY_FILE, "[]");
}

// Allows Express to read JSON data sent in HTTP requests.
app.use(express.json());

// Configures server-side session management.
app.use(session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false
}));

// app.use() registers functionality that Express uses when handling requests
// express.static() allows Express to serve files such as HTML, CSS, JavaScript, and images.
app.use(express.static("public"));

// Prevents unauthenticated users from accessing protected pages.
function requireAuth(req, res, next) {

    // Redirect visitors to the login page if no authenticated session exists.
    if (!req.session.user) {
        return res.redirect("/login.html");
    }

    // Allow authenticated students to continue to the requested route.
    next();
}

// Protects API endpoints that require an authenticated student.
function requireApiAuth(req, res, next) {

    // Reject requests without an authenticated session.
    if (!req.session.user) {
        return res.status(401).json({
            message: "Authentication required."
        });
    }

    // Allow authenticated requests to continue.
    next();
}

// Serves the private dashboard only to authenticated students.
app.get("/dashboard.html", requireAuth, (req, res) => {

    // Prevent the browser from caching the private dashboard.
    res.set("Cache-Control", "no-store");

    // Send the protected dashboard HTML file to the authenticated student.
    res.sendFile(path.join(__dirname, "private", "dashboard.html"));
});

// Returns the authenticated student's information.
app.get("/api/me", (req, res) => {

    // Prevent caching of private student information.
    res.set("Cache-Control", "no-store");

    // Reject requests from unauthenticated visitors.
    if (!req.session.user) {
        return res.status(401).json({
            message: "Authentication required."
        });
    }

    // Return the student's name and email from the session.
    res.json(req.session.user);
});

// Handles student logout requests.
app.post("/api/logout", (req, res) => {

    // Destroy the student's session on the server.
    req.session.destroy((error) => {

        // Handle session destruction errors.
        if (error) {
            console.error("Logout error:", error);
            return res.status(500).json({
                message: "Unable to log out."
            });
        }

        // Remove the session ID cookie from the browser.
        res.clearCookie("connect.sid");

        // Confirm successful logout.
        res.json({ message: "Logout successful!" });
    });
});

// Handles registration requests sent to /api/register.
app.post("/api/register", (req, res) => {

    // Read the student's information from the request body.
    const { name, email, password } = req.body || {};

    // Validate that all required registration fields are provided.
    if (!name || !email || !password) {
        return res.status(400).json({
            message: "All fields are required."
        });
    }

    // Ensure that all registration fields are strings.
    if (typeof name !== "string" ||
        typeof email !== "string" ||
        typeof password !== "string") {
        return res.status(400).json({
            message: "All fields must be strings."
        });
    }

    // Reject fields containing only whitespace.
    if (!name.trim() || !email.trim() || !password.trim()) {
        return res.status(400).json({
            message: "Fields cannot contain only whitespace."
        });
    }

    // Validate the email address format.
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailRegex.test(email.trim())) {
        return res.status(400).json({
            message: "Invalid email address."
        });
    }

    // Enforce the minimum password length.
    if (password.length < 8) {
        return res.status(400).json({
            message: "Password must be at least 8 characters long."
        });
    }

    // Prevent passwords exceeding bcrypt's 72-byte limit.
    if (Buffer.byteLength(password, "utf8") > 72) {
        return res.status(400).json({
            message: "Password must not exceed 72 bytes."
        });
    }

    // Store existing student accounts.
    let users;

    try {
        // Read and parse existing student accounts.
        users = JSON.parse(fs.readFileSync(USERS_FILE, "utf8"));
    } catch (error) {
        // Log the error on the server and return a safe response.
        console.error("Failed to read student records:", error);

        return res.status(500).json({
            message: "Unable to process registration."
        });
    }

    // Normalize the email address for consistent account identification.
    const normalizedEmail = email.trim().toLowerCase();

    // Check whether an account with this email already exists.
    const existingUser = users.find(user => user.email === normalizedEmail);

    if (existingUser) {
        return res.status(409).json({
            message: "An account with this email already exists."
        });
    }

    try {
        // Hash the password before storing the student account.
        const hashedPassword = bcrypt.hashSync(password, 10);

        // Create a student record containing validated information
        // and the hashed password.
        const newUser = {
            name: name.trim(),
            email: normalizedEmail,
            password: hashedPassword
        };

        // Add the new student account to the existing users array.
        users.push(newUser);

        // Save the updated student accounts to the JSON file.
        fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));

    } catch (error) {
        // Log the server-side error and return a safe response.
        console.error("Failed to create student account:", error);

        return res.status(500).json({
            message: "Unable to create student account."
        });
    }

    // Send a response back to the browser.
    res.json({ message: "Registration request received successfully!" });
});

// Handle student login requests.
app.post("/api/login", (req, res) => {

    // Retrieve the login credentials from the request body.
    const { email, password } = req.body || {};

    // Validate that both login credentials are provided as non-empty strings.
    if (typeof email !== "string" || typeof password !== "string" ||
        !email.trim() || !password) {
        return res.status(400).json({
            message: "Email and password are required."
        });
    }

    // Prevent passwords exceeding bcrypt's 72-byte limit.
    if (Buffer.byteLength(password, "utf8") > 72) {
        return res.status(400).json({
            message: "Password must not exceed 72 bytes."
        });
    }

    // Store existing student accounts.
    let users;

    try {
        // Read and parse existing student accounts.
        users = JSON.parse(fs.readFileSync(USERS_FILE, "utf8"));
    } catch (error) {
        // Log the error on the server and return a safe response.
        console.error("Failed to read student records:", error);

        return res.status(500).json({
            message: "Unable to process login."
        });
    }

    // Normalize the email address for consistent account identification.
    const normalizedEmail = email.trim().toLowerCase();

    // Find the registered student by email.
    const user = users.find(user => user.email === normalizedEmail);

    // Reject login if the student account does not exist.
    if (!user) {
        return res.status(401).json({
            message: "Invalid email or password."
        });
    }

    // Verify the entered password against the stored password hash.
    const isPasswordValid = bcrypt.compareSync(password, user.password);

    // Reject login if the password is incorrect.
    if (!isPasswordValid) {
        return res.status(401).json({
            message: "Invalid email or password."
        });
    }

    // Regenerate the session ID to prevent session fixation attacks.
    req.session.regenerate((error) => {
        if (error) {
            console.error("Failed to create student session:", error);
            return res.status(500).json({
                message: "Unable to complete login."
            });
        }

        // Store the authenticated student's identity in the session.
        req.session.user = {
            name: user.name,
            email: user.email
        };

        // Save the session before confirming successful login.
        req.session.save((error) => {
            if (error) {
                console.error("Failed to save student session:", error);
                return res.status(500).json({
                    message: "Unable to complete login."
                });
            }

            // Confirm that the student has successfully logged in.
            res.json({ message: "Login successful!" });
        });
    });

});

// Returns the available course groups to authenticated students.
app.get("/api/classes", requireApiAuth, (req, res) => {
    res.json(CLASSES);
});

// Retrieves the authenticated student's class enrollment.
app.get("/api/enrollment", requireApiAuth, (req, res) => {

    // Prevent caching of private student information.
    res.set("Cache-Control", "no-store");

    try {
        // Read existing enrollments.
        const enrollments = JSON.parse(
            fs.readFileSync(ENROLLMENTS_FILE, "utf8")
        );

        // Find the enrollment belonging to the authenticated student.
        const enrollment = enrollments.find(
            item => item.email === req.session.user.email
        );

        // Return the student's enrollment or null if none exists.
        res.json({ enrollment: enrollment || null });

    } catch (error) {
        console.error("Failed to retrieve enrollment:", error);

        res.status(500).json({
            message: "Unable to retrieve enrollment."
        });
    }
});

// Creates a class enrollment for the authenticated student.
app.post("/api/enrollment", requireApiAuth, (req, res) => {

    // Retrieve the selected class ID.
    const { classId } = req.body || {};

    // Verify that the selected class exists.
    const selectedClass = CLASSES.find(
        item => item.id === classId
    );

    if (!selectedClass) {
        return res.status(400).json({
            message: "Invalid class selection."
        });
    }

    try {
        // Read existing enrollments.
        const enrollments = JSON.parse(
            fs.readFileSync(ENROLLMENTS_FILE, "utf8")
        );

        // Identify the student using the authenticated session.
        const email = req.session.user.email;

        // Prevent multiple enrollments for the same student.
        const existingEnrollment = enrollments.find(
            item => item.email === email
        );

        if (existingEnrollment) {
            return res.status(409).json({
                message: "You already have a class enrollment."
            });
        }

        // Create the student's enrollment record.
        const enrollment = {
            email: email,
            classId: selectedClass.id
        };

        // Add and save the enrollment.
        enrollments.push(enrollment);

        fs.writeFileSync(
            ENROLLMENTS_FILE,
            JSON.stringify(enrollments, null, 2)
        );

        // Confirm successful enrollment creation.
        res.status(201).json({
            message: "Class selected successfully!",
            enrollment: enrollment
        });

    } catch (error) {
        console.error("Failed to create enrollment:", error);

        res.status(500).json({
            message: "Unable to select class."
        });
    }
});

// Updates the authenticated student's class enrollment.
app.put("/api/enrollment", requireApiAuth, (req, res) => {

    // Retrieve the newly selected class ID.
    const { classId } = req.body || {};

    // Verify that the selected class exists.
    const selectedClass = CLASSES.find(
        item => item.id === classId
    );

    if (!selectedClass) {
        return res.status(400).json({
            message: "Invalid class selection."
        });
    }

    try {
        // Read existing enrollments.
        const enrollments = JSON.parse(
            fs.readFileSync(ENROLLMENTS_FILE, "utf8")
        );

        // Identify the student using the authenticated session.
        const email = req.session.user.email;

        // Find the enrollment belonging to the authenticated student.
        const enrollment = enrollments.find(
            item => item.email === email
        );

        // Reject the request if the student has no existing enrollment.
        if (!enrollment) {
            return res.status(404).json({
                message: "No existing enrollment found."
            });
        }

        // Update the student's class selection.
        enrollment.classId = selectedClass.id;

        // Save the updated enrollments.
        fs.writeFileSync(
            ENROLLMENTS_FILE,
            JSON.stringify(enrollments, null, 2)
        );

        // Confirm successful enrollment update.
        res.json({
            message: "Class selection updated successfully!",
            enrollment: enrollment
        });

    } catch (error) {
        console.error("Failed to update enrollment:", error);

        res.status(500).json({
            message: "Unable to update class selection."
        });
    }
});

// Cancels the authenticated student's class enrollment.
app.delete("/api/enrollment", requireApiAuth, (req, res) => {

    try {
        // Read existing enrollments.
        const enrollments = JSON.parse(
            fs.readFileSync(ENROLLMENTS_FILE, "utf8")
        );

        // Identify the student using the authenticated session.
        const email = req.session.user.email;

        // Find the index of the student's enrollment.
        const enrollmentIndex = enrollments.findIndex(
            item => item.email === email
        );

        // Reject the request if no enrollment exists.
        if (enrollmentIndex === -1) {
            return res.status(404).json({
                message: "No existing enrollment found."
            });
        }

        // Remove only the authenticated student's enrollment.
        enrollments.splice(enrollmentIndex, 1);

        // Save the remaining enrollments.
        fs.writeFileSync(
            ENROLLMENTS_FILE,
            JSON.stringify(enrollments, null, 2)
        );

        // Confirm successful enrollment cancellation.
        res.json({
            message: "Class enrollment cancelled successfully!"
        });

    } catch (error) {
        console.error("Failed to cancel enrollment:", error);

        res.status(500).json({
            message: "Unable to cancel enrollment."
        });
    }
});

// app.listen() starts the server. The arrow function () => { ... } runs when the server starts listening.
app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
});