// Tests environment loading in isolated Node.js processes without real credentials.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const modulePath = require.resolve("../config");

function setup(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "java-config-"));
    const app = path.join(root, "app");
    fs.mkdirSync(app);
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    return { root, app };
}

function run(app, settings = {}) {
    const env = { ...process.env };
    for (const key of ["APP_ENV_FILE", "NODE_ENV", "CONFIG_TEST_VALUE", "NODE_OPTIONS"]) {
        delete env[key];
    }
    Object.assign(env, settings);
    return spawnSync(process.execPath, ["-e", `require(${JSON.stringify(modulePath)}).loadConfiguration(${JSON.stringify(app)}); console.log(process.env.CONFIG_TEST_VALUE || "unset");`], { env, encoding: "utf8" });
}

test("local configuration loads from the project directory", t => {
    const { app } = setup(t);
    fs.writeFileSync(path.join(app, ".env"), "CONFIG_TEST_VALUE=local\n");
    const result = run(app);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), "local");
});

test("local startup permits missing .env when variables are supplied", t => {
    const { app } = setup(t);
    const result = run(app, { CONFIG_TEST_VALUE: "host" });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), "host");
});

test("production loads an explicit external environment file", t => {
    const { root, app } = setup(t);
    const file = path.join(root, "production.env");
    fs.writeFileSync(file, "CONFIG_TEST_VALUE=external\n");
    const result = run(app, { NODE_ENV: "production", APP_ENV_FILE: file });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), "external");
});

test("production ignores the local .env when host variables are provided", t => {
    const { app } = setup(t);
    fs.writeFileSync(path.join(app, ".env"), "CONFIG_TEST_VALUE=local\n");
    const result = run(app, { NODE_ENV: "production", CONFIG_TEST_VALUE: "host" });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), "host");
});

test("explicit relative and in-application environment files are rejected", t => {
    const { app } = setup(t);
    const file = path.join(app, ".env");
    fs.writeFileSync(file, "CONFIG_TEST_VALUE=local\n");
    for (const configured of ["production.env", file]) {
        const result = run(app, { NODE_ENV: "production", APP_ENV_FILE: configured });
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, /APP_ENV_FILE must be/);
    }
});

test("missing explicit configuration fails rather than using a fallback", t => {
    const { root, app } = setup(t);
    const result = run(app, { NODE_ENV: "production", APP_ENV_FILE: path.join(root, "missing.env") });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /ENOENT/);
});

test("local .env cannot silently switch the app into production", t => {
    const { app } = setup(t);
    fs.writeFileSync(path.join(app, ".env"), "NODE_ENV=production\n");
    const result = run(app);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Production must use host environment variables/);
});
