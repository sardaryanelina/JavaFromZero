// Loads local settings or a private environment file supplied by the hosting platform.
const fs = require("fs");
const path = require("path");

function loadConfiguration(appDirectory) {
    // Node.js 22 or newer supports the built-in environment loader and file flushing.
    if (Number(process.versions.node.split(".")[0]) < 22) {
        throw new Error("Node.js 22 or newer is required.");
    }

    const configuredFile = process.env.APP_ENV_FILE;
    if (configuredFile !== undefined) {
        // An explicitly configured file must exist outside the deployed application.
        if (!path.isAbsolute(configuredFile)) {
            throw new Error("APP_ENV_FILE must be an absolute private file path.");
        }
        const realFile = fs.realpathSync(configuredFile);
        const realApp = fs.realpathSync(appDirectory);
        const relative = path.relative(realApp, realFile);
        if (relative === "" || (!path.isAbsolute(relative) &&
            relative !== ".." && !relative.startsWith(".." + path.sep))) {
            throw new Error("APP_ENV_FILE must be outside the application directory.");
        }
        if (!fs.statSync(realFile).isFile()) {
            throw new Error("APP_ENV_FILE must be a file.");
        }
        // Missing or unreadable explicit configuration must stop startup.
        process.loadEnvFile(realFile);
    } else if (process.env.NODE_ENV !== "production") {
        // Local development keeps the existing .env file in the project root.
        try {
            process.loadEnvFile(path.join(appDirectory, ".env"));
        } catch (error) {
            if (error.code !== "ENOENT") {
                throw error;
            }
        }
        if (process.env.NODE_ENV === "production") {
            throw new Error("Production must use host environment variables or APP_ENV_FILE, not the local .env file.");
        }
    }
}

module.exports = { loadConfiguration };
