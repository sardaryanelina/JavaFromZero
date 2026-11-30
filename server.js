// Loads local environment variables if a .env file exists.
// Hosting platforms can provide environment variables directly.
try {
    process.loadEnvFile();
} catch (error) {
    if (error.code !== "ENOENT") {
        throw error;
    }
}

// Loads Express for handling HTTP requests and responses.
const express = require("express");

// Provides server-side session management for student authentication.
const session = require("express-session");

// Adds security-related HTTP response headers.
const helmet = require("helmet");

// Limits repeated authentication requests.
const { rateLimit } = require("express-rate-limit");

// Hashes and verifies user passwords securely.
const bcrypt = require("bcrypt");

// Provides file system operations for reading and writing student data.
const fs = require("fs");

// Constructs file and directory paths across operating systems.
const path = require("path");

// This creates an Express application that will handle requests from the browser.
const app = express();

// Reads the server port and environment from the configuration.
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === "production";

// Require a strong session secret and a valid server port.
if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
    throw new Error("SESSION_SECRET must contain at least 32 characters.");
}

if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
    throw new Error("Invalid server port.");
}

// Only trust one reverse proxy when explicitly configured by the host.
if (process.env.TRUST_PROXY === "1") {
    app.set("trust proxy", 1);
}

// Allow requests from the application's own origin only.
const allowedOrigins = new Set();

if (!isProduction) {
    allowedOrigins.add(`http://localhost:${PORT}`);
    allowedOrigins.add(`http://127.0.0.1:${PORT}`);
}

if (process.env.APP_ORIGIN) {
    const origin = new URL(process.env.APP_ORIGIN);

    // Require an origin without a path, query, credentials or fragment.
    if (process.env.APP_ORIGIN !== origin.origin ||
        !["http:", "https:"].includes(origin.protocol) ||
        (isProduction && origin.protocol !== "https:")) {
        throw new Error("APP_ORIGIN must be a valid application origin (HTTPS in production).");
    }

    allowedOrigins.add(origin.origin);
} else if (isProduction) {
    throw new Error("APP_ORIGIN is required in production.");
}

// Shared cookie settings for session creation and logout.
const sessionCookieOptions = {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    path: "/"
};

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

// Defines valid weekdays for student availability requests.
const VALID_DAYS = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday"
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

// Configure HTTP security headers while allowing existing Bootstrap assets.
// Inline styles are allowed for Bootstrap components, but inline scripts are not.
app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            scriptSrc: ["'self'", "https://cdn.jsdelivr.net"],
            styleSrc: ["'self'", "https://cdn.jsdelivr.net", "'unsafe-inline'"],
            fontSrc: ["'self'", "https://cdn.jsdelivr.net"],
            imgSrc: ["'self'", "data:"],
            connectSrc: ["'self'"],
            formAction: ["'self'"],
            frameAncestors: ["'none'"],
            upgradeInsecureRequests: isProduction ? [] : null
        }
    },
    strictTransportSecurity: isProduction ? undefined : false
}));

// Require HTTPS in production. A trusted reverse proxy may terminate TLS.
app.use((req, res, next) => {
    if (isProduction && !req.secure) {
        return res.status(400).json({ message: "HTTPS is required." });
    }
    next();
});

// Prevent caching of API responses containing student information.
app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});

// Protect state-changing API requests against cross-site request forgery.
// Browsers supply the Origin header for same-origin POST, PUT and DELETE requests.
// Requests with a missing or unrecognized origin are rejected.
app.use("/api", (req, res, next) => {
    if (["GET", "HEAD", "OPTIONS"].includes(req.method)) {
        return next();
    }

    if (!allowedOrigins.has(req.get("Origin"))) {
        return res.status(403).json({
            message: "Request origin is not allowed."
        });
    }

    next();
});

// Limit repeated login and registration requests from the same IP address.
// These limits count all attempts and use an in-memory store for local testing.
const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { message: "Too many login attempts. Please try again later." }
});

const registrationLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 10,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { message: "Too many registration attempts. Please try again later." }
});

// Apply the limits before parsing request bodies or creating sessions.
app.post("/api/login", loginLimiter);
app.post("/api/register", registrationLimiter);

// Allows Express to read JSON data sent in HTTP requests.
app.use(express.json({ limit: "16kb" }));

// Configures server-side session management.
// A persistent session store will be added during the storage phase.
app.use(session({
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
        ...sessionCookieOptions,
        maxAge: 8 * 60 * 60 * 1000
    }
}));

// Serve only files located inside the public directory.
app.use(express.static(path.join(__dirname, "public")));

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

// Validates student availability request information.
function validateAvailability(days, startTime, endTime, notes) {

    // Require at least one valid weekday.
    if (!Array.isArray(days) ||
        days.length === 0 ||
        !days.every(day => VALID_DAYS.includes(day))) {
        return "Please select valid days.";
    }

    // Prevent duplicate weekdays.
    if (new Set(days).size !== days.length) {
        return "Duplicate days are not allowed.";
    }
    // Validate the 24-hour time format with 15-minute intervals.
    const timeRegex = /^([01]\d|2[0-3]):(00|15|30|45)$/;

    if (typeof startTime !== "string" ||
        typeof endTime !== "string" ||
        !timeRegex.test(startTime) ||
        !timeRegex.test(endTime)) {
        return "Please select valid times in 15-minute intervals.";
    }

    // Ensure the end time is later than the start time.
    if (startTime >= endTime) {
        return "End time must be later than start time.";
    }

    // Validate optional additional information.
    if (typeof notes !== "string" || notes.length > 500) {
        return "Additional information must be text and cannot exceed 500 characters.";
    }

    // Return null when all information is valid.
    return null;
}

// Safely saves JSON data by replacing the original file
// only after the temporary file has been written successfully.
function saveJsonFile(filePath, data) {

    const tempPath = filePath + ".tmp";

    fs.writeFileSync(
        tempPath,
        JSON.stringify(data, null, 2)
    );

    fs.renameSync(tempPath, filePath);
}

// Saves a new student selection and removes the previous one.
// Restores the destination records if the second save fails.
function saveTransition(
    destinationFile,
    destinationRecords,
    sourceFile,
    sourceRecords
) {

    // Preserve the original destination records for rollback.
    const originalRecords = JSON.parse(
        fs.readFileSync(destinationFile, "utf8")
    );

    // Save the student's new selection first.
    saveJsonFile(destinationFile, destinationRecords);

    try {

        // Remove the student's previous selection.
        saveJsonFile(sourceFile, sourceRecords);

    } catch (error) {

        // Restore the original destination records if removal fails.
        saveJsonFile(destinationFile, originalRecords);

        throw error;
    }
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
        res.clearCookie("connect.sid", sessionCookieOptions);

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

    // Retrieve the selected class ID and transition confirmation.
    const { classId, confirmTransition = false } = req.body || {};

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

        // Read existing availability requests.
        const requests = JSON.parse(
            fs.readFileSync(AVAILABILITY_FILE, "utf8")
        );

        // Check whether the student has an active availability request.
        const existingRequest = requests.find(
            item => item.email === email
        );

        // Require confirmation before replacing an availability request.
        if (existingRequest && confirmTransition !== true) {
            return res.status(409).json({
                message: "Enrolling in a class will withdraw your availability request.",
                requiresConfirmation: true
            });
        }

        // Create the student's enrollment record.
        const enrollment = {
            email: email,
            classId: selectedClass.id
        };

        // Add the student's new enrollment.
        enrollments.push(enrollment);

        if (existingRequest) {

            // Remove only the authenticated student's availability request.
            const remainingRequests = requests.filter(
                item => item.email !== email
            );

            // Save the enrollment and withdraw the previous request.
            saveTransition(
                ENROLLMENTS_FILE,
                enrollments,
                AVAILABILITY_FILE,
                remainingRequests
            );

        } else {

            // Save a regular enrollment when no transition is needed.
            saveJsonFile(ENROLLMENTS_FILE, enrollments);
        }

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

        // Read existing availability requests.
        const requests = JSON.parse(
            fs.readFileSync(AVAILABILITY_FILE, "utf8")
        );

        // Prevent updates when conflicting student records exist.
        if (requests.some(item => item.email === email)) {
            return res.status(409).json({
                message: "Conflicting enrollment and availability records exist."
            });
        }

        // Update the student's class selection.
        enrollment.classId = selectedClass.id;

        // Safely save the updated enrollments.
        saveJsonFile(ENROLLMENTS_FILE, enrollments);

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

        // Safely save the remaining enrollments.
        saveJsonFile(ENROLLMENTS_FILE, enrollments);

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

// Retrieves the authenticated student's availability request.
app.get("/api/availability", requireApiAuth, (req, res) => {

    // Prevent caching of private student information.
    res.set("Cache-Control", "no-store");

    try {
        // Read existing availability requests.
        const requests = JSON.parse(
            fs.readFileSync(AVAILABILITY_FILE, "utf8")
        );

        // Find the authenticated student's request.
        const availability = requests.find(
            item => item.email === req.session.user.email
        );

        // Return the request or null if none exists.
        res.json({ availability: availability || null });

    } catch (error) {
        console.error("Failed to retrieve availability:", error);

        res.status(500).json({
            message: "Unable to retrieve availability."
        });
    }
});

// Creates an availability request for the authenticated student.
app.post("/api/availability", requireApiAuth, (req, res) => {

    // Retrieve availability information and transition confirmation.
    const {
        days,
        startTime,
        endTime,
        notes = "",
        confirmTransition = false
    } = req.body || {};

    // Validate the submitted information.
    const validationError = validateAvailability(
        days, startTime, endTime, notes
    );

    if (validationError) {
        return res.status(400).json({
            message: validationError
        });
    }

    try {
        // Read existing availability requests.
        const requests = JSON.parse(
            fs.readFileSync(AVAILABILITY_FILE, "utf8")
        );

        // Identify the authenticated student.
        const email = req.session.user.email;

        // Prevent duplicate availability requests.
        const existingRequest = requests.find(
            item => item.email === email
        );

        if (existingRequest) {
            return res.status(409).json({
                message: "You already have an availability request."
            });
        }

        // Read existing class enrollments.
        const enrollments = JSON.parse(
            fs.readFileSync(ENROLLMENTS_FILE, "utf8")
        );

        // Check whether the student is currently enrolled.
        const existingEnrollment = enrollments.find(
            item => item.email === email
        );

        // Require confirmation before cancelling an existing enrollment.
        if (existingEnrollment && confirmTransition !== true) {
            return res.status(409).json({
                message: "Submitting availability will cancel your current enrollment.",
                requiresConfirmation: true
            });
        }

        // Create the student's availability record.
        const availability = {
            email: email,
            days: days,
            startTime: startTime,
            endTime: endTime,
            notes: notes.trim()
        };

        // Add the student's new availability request.
        requests.push(availability);

        if (existingEnrollment) {

            // Remove only the authenticated student's enrollment.
            const remainingEnrollments = enrollments.filter(
                item => item.email !== email
            );

            // Save availability and cancel the previous enrollment.
            saveTransition(
                AVAILABILITY_FILE,
                requests,
                ENROLLMENTS_FILE,
                remainingEnrollments
            );

        } else {

            // Save a regular availability request.
            saveJsonFile(AVAILABILITY_FILE, requests);
        }

        // Confirm successful submission.
        res.status(201).json({
            message: "Availability submitted successfully!",
            availability: availability
        });

    } catch (error) {
        console.error("Failed to create availability:", error);

        res.status(500).json({
            message: "Unable to submit availability."
        });
    }
});

// Updates the authenticated student's availability request.
app.put("/api/availability", requireApiAuth, (req, res) => {

    // Retrieve the updated availability information.
    const { days, startTime, endTime, notes = "" } = req.body || {};

    // Validate the updated information.
    const validationError = validateAvailability(
        days, startTime, endTime, notes
    );

    if (validationError) {
        return res.status(400).json({
            message: validationError
        });
    }

    try {
        // Read existing availability requests.
        const requests = JSON.parse(
            fs.readFileSync(AVAILABILITY_FILE, "utf8")
        );

        // Find the authenticated student's request.
        const availability = requests.find(
            item => item.email === req.session.user.email
        );

        // Reject the request if no existing record is found.
        if (!availability) {
            return res.status(404).json({
                message: "No availability request found."
            });
        }

        // Read existing class enrollments.
        const enrollments = JSON.parse(
            fs.readFileSync(ENROLLMENTS_FILE, "utf8")
        );

        // Prevent updates when conflicting student records exist.
        if (enrollments.some(
            item => item.email === req.session.user.email
        )) {
            return res.status(409).json({
                message: "Conflicting enrollment and availability records exist."
            });
        }

        // Update the student's availability information.
        availability.days = days;
        availability.startTime = startTime;
        availability.endTime = endTime;
        availability.notes = notes.trim();

        // Safely save the updated requests.
        saveJsonFile(AVAILABILITY_FILE, requests);

        // Confirm successful update.
        res.json({
            message: "Availability updated successfully!",
            availability: availability
        });

    } catch (error) {
        console.error("Failed to update availability:", error);

        res.status(500).json({
            message: "Unable to update availability."
        });
    }
});

// Deletes the authenticated student's availability request.
app.delete("/api/availability", requireApiAuth, (req, res) => {

    try {
        // Read existing availability requests.
        const requests = JSON.parse(
            fs.readFileSync(AVAILABILITY_FILE, "utf8")
        );

        // Find the index of the authenticated student's request.
        const requestIndex = requests.findIndex(
            item => item.email === req.session.user.email
        );

        // Reject the request if no existing record is found.
        if (requestIndex === -1) {
            return res.status(404).json({
                message: "No availability request found."
            });
        }

        // Remove only the authenticated student's request.
        requests.splice(requestIndex, 1);

        // Safely save the remaining availability requests.
        saveJsonFile(AVAILABILITY_FILE, requests);

        // Confirm successful withdrawal.
        res.json({
            message: "Availability request withdrawn successfully!"
        });

    } catch (error) {
        console.error("Failed to delete availability:", error);

        res.status(500).json({
            message: "Unable to withdraw availability."
        });
    }
});

// Handle malformed or oversized request bodies without exposing server details.
app.use((error, req, res, next) => {
    if (res.headersSent) {
        return next(error);
    }

    if (error.type === "entity.parse.failed") {
        return res.status(400).json({ message: "Invalid JSON request." });
    }

    if (error.type === "entity.too.large") {
        return res.status(413).json({ message: "Request body is too large." });
    }

    console.error("Unexpected server error:", error);
    res.status(500).json({ message: "Unable to process the request." });
});

// app.listen() starts the server. The arrow function () => { ... } runs when the server starts listening.
app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
});