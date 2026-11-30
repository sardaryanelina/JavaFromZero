// Provides safe JSON file storage for student records.
const fs = require("fs");
const path = require("path");
const { randomUUID } = require("crypto");

// Reads JSON without replacing invalid or missing records with empty data.
function readJsonFile(filePath) {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

// Writes a complete temporary file before replacing the original file.
function saveJsonFile(filePath, data) {
    const tempPath = `${filePath}.${randomUUID()}.tmp`;
    try {
        fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), {
            flag: "wx", mode: 0o600, flush: true
        });
        fs.renameSync(tempPath, filePath);
    } finally {
        // Remove a temporary file left behind by a failed write.
        fs.rmSync(tempPath, { force: true });
    }
}

// Checks whether a path is inside a directory, including the directory itself.
function isInside(parent, child) {
    const relative = path.relative(parent, child);
    return relative === "" || (!path.isAbsolute(relative) &&
        relative !== ".." && !relative.startsWith(".." + path.sep));
}

// Resolves the private storage directory for local or production use.
function resolveDataDirectory(appDirectory, configuredDirectory, isProduction) {
    if (isProduction && (!configuredDirectory || !path.isAbsolute(configuredDirectory))) {
        throw new Error("Production DATA_DIR must be an absolute private directory path.");
    }
    const directory = path.resolve(appDirectory, configuredDirectory || "data");
    if (isInside(path.join(appDirectory, "public"), directory) ||
        (isProduction && isInside(appDirectory, directory))) {
        throw new Error("DATA_DIR must be outside the public directory and, in production, outside the application directory.");
    }
    // Require a pre-created production directory so deployment cannot silently use a local fallback.
    if (!isProduction) {
        fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    }
    const realDirectory = fs.realpathSync(directory);
    const realApp = fs.realpathSync(appDirectory);
    const publicPath = path.join(realApp, "public");
    const realPublic = fs.existsSync(publicPath) ? fs.realpathSync(publicPath) : publicPath;
    if (isInside(realPublic, realDirectory) ||
        (isProduction && isInside(realApp, realDirectory))) {
        throw new Error("DATA_DIR resolves to a non-private location.");
    }
    if (!fs.statSync(realDirectory).isDirectory()) {
        throw new Error("DATA_DIR must be a directory.");
    }
    return realDirectory;
}

// Prevents duplicate or conflicting class selections for a student.
function validateSelections(selections) {
    if (!selections || !Array.isArray(selections.enrollments) ||
        !Array.isArray(selections.availability)) {
        throw new Error("Invalid selection storage format.");
    }
    const emails = new Set();
    for (const record of [...selections.enrollments, ...selections.availability]) {
        if (!record || typeof record.email !== "string" || !record.email ||
            emails.has(record.email.toLowerCase())) {
            throw new Error("Duplicate, conflicting or invalid student selection records.");
        }
        emails.add(record.email.toLowerCase());
    }
    return selections;
}

// Initializes storage and imports legacy selection files once.
// Original files are retained as a backup and are no longer updated.
function initializeStorage(directory) {
    const usersFile = path.join(directory, "users.json");
    const selectionsFile = path.join(directory, "selections.json");
    const enrollmentsFile = path.join(directory, "enrollments.json");
    const availabilityFile = path.join(directory, "availability.json");

    if (!fs.existsSync(usersFile)) {
        if ([selectionsFile, enrollmentsFile, availabilityFile].some(file => fs.existsSync(file))) {
            throw new Error("Student accounts are missing from existing storage.");
        }
        saveJsonFile(usersFile, []);
    }
    const users = readJsonFile(usersFile);
    if (!Array.isArray(users)) {
        throw new Error("Invalid student account storage format.");
    }
    if (!fs.existsSync(selectionsFile)) {
        const hasEnrollments = fs.existsSync(enrollmentsFile);
        const hasAvailability = fs.existsSync(availabilityFile);
        if (hasEnrollments !== hasAvailability) {
            throw new Error("A legacy selection file is missing; restore both files before migration.");
        }
        const selections = {
            enrollments: hasEnrollments ? readJsonFile(enrollmentsFile) : [],
            availability: hasAvailability ? readJsonFile(availabilityFile) : []
        };
        saveJsonFile(selectionsFile, validateSelections(selections));
    }
    validateSelections(readJsonFile(selectionsFile));
    return { usersFile, selectionsFile };
}

module.exports = {
    readJsonFile, saveJsonFile, resolveDataDirectory,
    initializeStorage, validateSelections
};
