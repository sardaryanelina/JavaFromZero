// Loads local settings or private production configuration before other modules.
const { loadConfiguration } = require("./config");
loadConfiguration(__dirname);

// Loads Express for handling HTTP requests and responses.
const express = require("express");

// Provides server-side session management for student authentication.
const session = require("express-session");

// Adds security-related HTTP response headers.
const helmet = require("helmet");

// Limits repeated authentication requests.
const { rateLimit, ipKeyGenerator } = require("express-rate-limit");
const { isIP } = require("node:net");

// Hashes and verifies user passwords securely.
const bcrypt = require("bcrypt");

// Constructs file and directory paths across operating systems.
const path = require("path");
const { randomUUID } = require("node:crypto");

// Loads helpers for private, persistent JSON storage.
const {
    readJsonFile, saveJsonFile, resolveDataDirectory,
    initializeStorage, validateSelections
} = require("./storage");

// Loads persistent server-side session storage.
const { JsonSessionStore, SESSION_MAX_AGE } = require("./session-store");
const teaching = require("./teaching");
const { installTeachingRoutes } = require("./teaching-routes");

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

// Use a configurable private directory, separate from production deployments.
const DATA_DIR = resolveDataDirectory(__dirname, process.env.DATA_DIR, isProduction);
const { usersFile: USERS_FILE, selectionsFile: SELECTIONS_FILE } = initializeStorage(DATA_DIR);
const teachingStore = teaching.createTeachingStore(DATA_DIR);
// Assign identifiers to legacy enrollments without granting access or changing the selected group.
const migratedSelections = validateSelections(readJsonFile(SELECTIONS_FILE));
let enrollmentMigrationNeeded = false;
for (const enrollment of migratedSelections.enrollments) {
    if (!enrollment.selectionId) {
        enrollment.selectionId = randomUUID();
        enrollmentMigrationNeeded = true;
    }
}
if (enrollmentMigrationNeeded) saveJsonFile(SELECTIONS_FILE, migratedSelections);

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

// IIS may append a changing source port to the forwarded client IP.
// Preserve bare IPv6 addresses and use the library's IPv6 subnet protection.
function rateLimitKey(req) {
    let ip = req.ip || "";
    const bracketed = ip.match(/^\[([^\]]+)\]:\d+$/);
    const ipv4WithPort = ip.match(/^([^:]+):\d+$/);

    if (bracketed && isIP(bracketed[1]) === 6) {
        ip = bracketed[1];
    } else if (ipv4WithPort && isIP(ipv4WithPort[1]) === 4) {
        ip = ipv4WithPort[1];
    }

    // Unexpected address formats share a conservative fallback key.
    return isIP(ip) ? ipKeyGenerator(ip) : "unknown-client";
}

// Limit repeated login and registration requests from the same IP address.
// These limits count all attempts. The in-memory counters reset on restart.
const loginLimiter = rateLimit({
    keyGenerator: rateLimitKey,
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { message: "Too many login attempts. Please try again later." }
});

const registrationLimiter = rateLimit({
    keyGenerator: rateLimitKey,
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
// Store sessions in the same private directory as student records.
const sessionStore = new JsonSessionStore(DATA_DIR);

// Periodically remove expired sessions without keeping the process alive.
const sessionCleanup = setInterval(() => {
    try {
        sessionStore.pruneExpired();
    } catch (error) {
        console.error("Session cleanup failed:", error.code || error.name);
    }
}, 15 * 60 * 1000);
sessionCleanup.unref();

app.use(session({
    store: sessionStore,
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
        ...sessionCookieOptions,
        maxAge: SESSION_MAX_AGE
    }
}));

// Serve only files located inside the public directory.
app.use(express.static(path.join(__dirname, "public")));

// Look up the account on every protected request. A legacy session is a student
// session at version zero. Role or password changes invalidate older sessions.
function authenticatedAccount(req) {
    const identity = req.session.user;
    if (!identity || typeof identity.email !== "string") return null;
    const user = readJsonFile(USERS_FILE).find(u => u.email === identity.email);
    if (!user || teaching.roleOf(user) !== (identity.role || "student") ||
        teaching.versionOf(user) !== (identity.authVersion || 0)) return null;
    return user;
}

function requireAuth(req, res, next) {
    const account = authenticatedAccount(req);
    if (!account) return res.redirect("/login.html");
    req.account = account;
    next();
}

function requireAccount(req, res, next) {
    const account = authenticatedAccount(req);
    if (!account) return res.status(401).json({ message: "Authentication required." });
    req.account = account;
    next();
}

// Existing enrollment and availability endpoints are student-only.
function requireApiAuth(req, res, next) {
    requireAccount(req, res, () => {
        if (teaching.roleOf(req.account) !== "student") {
            return res.status(403).json({ message: "Student access required." });
        }
        next();
    });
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

// Read both types of class selections from the same JSON document.
function readSelections() {
    return validateSelections(readJsonFile(SELECTIONS_FILE));
}

// Save both types together so a transition needs only one file replacement.
function saveSelections(selections) {
    saveJsonFile(SELECTIONS_FILE, validateSelections(selections));
}

// Serves the private dashboard only to authenticated students.
app.get("/dashboard.html", requireAuth, (req, res) => {

    // Prevent the browser from caching the private dashboard.
    res.set("Cache-Control", "no-store");

    if (teaching.roleOf(req.account) === "instructor") return res.redirect("/instructor.html");
    // Send the protected dashboard HTML file to the authenticated student.
    res.sendFile(path.join(__dirname, "private", "dashboard.html"));
});

// The same public Dashboard link works for both roles.
app.get("/instructor.html", requireAuth, (req, res) => {
    res.set("Cache-Control", "no-store");
    if (teaching.roleOf(req.account) !== "instructor") return res.status(403).send("Instructor access required.");
    res.sendFile(path.join(__dirname, "private", "instructor.html"));
});

// Return only safe fields, with current profile information and role.
app.get("/api/me", requireAccount, (req, res) => {
    const { name, email } = req.account;
    res.json({ name, email, role: teaching.roleOf(req.account) });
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
    if (!name.trim() || !email.trim() || !password.trim() || name.trim().length > 120 || email.trim().length > 254) {
        return res.status(400).json({
            message: "Enter a valid name (up to 120 characters), email and password."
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
        users = readJsonFile(USERS_FILE);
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
            password: hashedPassword,
            role: "student",
            authVersion: 0
        };

        // Add the new student account to the existing users array.
        users.push(newUser);

        // Save the updated student accounts to the JSON file.
        saveJsonFile(USERS_FILE, users);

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
        users = readJsonFile(USERS_FILE);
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
            email: user.email,
            role: teaching.roleOf(user),
            authVersion: teaching.versionOf(user)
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
    const data = teachingStore.read();
    const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const clock = value => {
        const [hour, minute] = value.split(":");
        return `${Number(hour) % 12 || 12}:${minute} ${Number(hour) >= 12 ? "PM" : "AM"}`;
    };
    res.json(CLASSES.map(base => {
        const sessions = teaching.groupSessions(data, base.id).filter(s => !s.cancelled)
            .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
        if (!sessions.length) return { ...base, days: "No scheduled sessions", time: "Not scheduled", startDate: null };
        const days = [...new Set(sessions.map(s => weekdays[new Date(s.date + "T00:00:00Z").getUTCDay()]))];
        const times = [...new Set(sessions.map(s => `${clock(s.start)}–${clock(s.end)}`))];
        return { ...base, days: days.length <= 2 ? days.join(" & ") : "Varies by session",
            time: times.length === 1 ? times[0] : "Varies by session", startDate: sessions[0].date };
    }));
});

// Retrieves the authenticated student's class enrollment.
app.get("/api/enrollment", requireApiAuth, (req, res) => {

    // Prevent caching of private student information.
    res.set("Cache-Control", "no-store");

    try {
        // Read the current class selections from persistent storage.
        const selections = readSelections();
        const enrollments = selections.enrollments;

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
        // Read the current class selections from persistent storage.
        const selections = readSelections();
        const enrollments = selections.enrollments;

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

        // Read existing availability requests from the same document.
        const requests = selections.availability;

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
            classId: selectedClass.id,
            selectionId: randomUUID(),
            access: "pending"
        };

        // Add the student's new enrollment.
        enrollments.push(enrollment);

        if (existingRequest) {

            // Remove only the authenticated student's availability request.
            const remainingRequests = requests.filter(
                item => item.email !== email
            );

            // Withdraw the previous request in the same document.
            selections.availability = remainingRequests;

        }

        // Save the complete selection state in one file replacement.
        saveSelections(selections);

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
        // Read the current class selections from persistent storage.
        const selections = readSelections();
        const enrollments = selections.enrollments;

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

        // Read existing availability requests from the same document.
        const requests = selections.availability;

        // Prevent updates when conflicting student records exist.
        if (requests.some(item => item.email === email)) {
            return res.status(409).json({
                message: "Conflicting enrollment and availability records exist."
            });
        }

        // Update the student's class selection.
        if (enrollment.classId !== selectedClass.id) {
            enrollment.classId = selectedClass.id;
            enrollment.selectionId = randomUUID();
            enrollment.access = "pending";
        }

        // Safely save the updated enrollments.
        saveSelections(selections);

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
        // Read the current class selections from persistent storage.
        const selections = readSelections();
        const enrollments = selections.enrollments;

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
        saveSelections(selections);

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
        // Read the current class selections from persistent storage.
        const selections = readSelections();
        const requests = selections.availability;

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
        // Read the current class selections from persistent storage.
        const selections = readSelections();
        const requests = selections.availability;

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

        // Read existing class enrollments from the same document.
        const enrollments = selections.enrollments;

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

            // Cancel the previous enrollment in the same document.
            selections.enrollments = remainingEnrollments;

        }

        // Save the complete selection state in one file replacement.
        saveSelections(selections);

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
        // Read the current class selections from persistent storage.
        const selections = readSelections();
        const requests = selections.availability;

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

        // Read existing class enrollments from the same document.
        const enrollments = selections.enrollments;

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
        saveSelections(selections);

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
        // Read the current class selections from persistent storage.
        const selections = readSelections();
        const requests = selections.availability;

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
        saveSelections(selections);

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

// Install instructor, learning library, payment and account routes behind the same security middleware.
installTeachingRoutes(app, {
    store: teachingStore,
    readUsers: () => readJsonFile(USERS_FILE),
    saveUsers: users => saveJsonFile(USERS_FILE, users),
    readSelections, saveSelections, requireAccount, bcrypt,
    passwordLimiter: rateLimit({ keyGenerator: rateLimitKey, windowMs: 15 * 60 * 1000, limit: 10,
        standardHeaders: "draft-8", legacyHeaders: false,
        message: { message: "Too many password change attempts. Please try again later." } })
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

    console.error("Unexpected server error:", error.code || error.name);
    res.status(500).json({ message: "Unable to process the request." });
});

// app.listen() starts the server. The arrow function () => { ... } runs when the server starts listening.
app.listen(PORT, () => {
    console.log(`Server running at http://localhost:${PORT}`);
});